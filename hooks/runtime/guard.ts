// Guard mode's setting as last read from the store: kept for the readers that cannot wait on it
// (the tool.check hook, the status line).

export class Guard {
  isOn = false
}
