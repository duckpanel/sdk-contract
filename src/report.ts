type Status = 'PASS' | 'FAIL' | 'SKIP'

export class Report {
  private results = new Map<string, { status: Status, reason: string }>()

  add(rule: string, status: Status, reason = '') {
    // Any failure wins. A skip counts only if no scenario exercised the rule.
    const previous = this.results.get(rule)
    if (previous?.status === 'FAIL' || (previous && status === 'SKIP')) return
    this.results.set(rule, { status, reason })
  }

  print(write: (line: string) => void) {
    let code = 0
    for (const [rule, { status, reason }] of this.results) {
      if (status === 'FAIL') code = 1
      write([status, rule, reason].join(' ').replace(/\s+/g, ' ').trim())
    }
    return code
  }
}
