import { describe, it, expect } from 'vitest'
import { parseShellWrites } from './stage'

describe('parseShellWrites redirect targets', () => {
  it('ignores stderr-to-/dev/null suppression', () => {
    expect(parseShellWrites('ls foo 2>/dev/null')).toEqual([])
    expect(parseShellWrites('cat bar > /dev/null')).toEqual([])
  })

  it('ignores fd duplications', () => {
    expect(parseShellWrites('run-thing 2>&1')).toEqual([])
    expect(parseShellWrites('echo oops >&2')).toEqual([])
  })

  it('still records the real file when fd noise trails it', () => {
    expect(parseShellWrites('make build > out.txt 2>&1')).toEqual([
      { path: 'out.txt', op: 'create' },
    ])
    expect(parseShellWrites('make build >> log.txt 2>/dev/null')).toEqual([
      { path: 'log.txt', op: 'append' },
    ])
  })

  it('ignores /dev/ sinks in echo and tee forms', () => {
    expect(parseShellWrites('echo done > /dev/null')).toEqual([])
    expect(parseShellWrites('run | tee /dev/null out.log')).toEqual([
      { path: 'out.log', op: 'create' },
    ])
  })

  it('keeps recording ordinary redirect writes', () => {
    expect(parseShellWrites('echo hi > note.txt')).toEqual([
      { path: 'note.txt', op: 'create', content: 'hi\n' },
    ])
    expect(parseShellWrites('./gen.sh > result.json')).toEqual([
      { path: 'result.json', op: 'create' },
    ])
  })
})
