// Guard mode's setting and the person's own rules, as last read from the store: kept for the
// readers that cannot wait on it (the tool.check hook, the threat matrix, the status line).

export class Guard {
  isOn = false
  /** The person's rules: each a red alert, matched against a command, a file path or a tool. */
  rules: readonly string[] = []
}
