const actions = { Thumb_Up: 1, Thumb_Down: -1 }
const names = { Thumb_Up: '拇指向上', Thumb_Down: '拇指向下' }

function readAction(result) {
  return result.hand && result.score >= 0.65 ? actions[result.label] || 0 : 0
}

class GestureGate {
  constructor() {
    this.reset()
  }

  reset() {
    this.breakSequence()
    this.armed = true
  }

  breakSequence() {
    this.candidate = 0
    this.frames = 0
    this.neutral = 0
  }

  accept(action, score) {
    if (!this.armed) {
      this.neutral = action ? 0 : this.neutral + 1
      if (this.neutral === 2) this.reset()
      return 0
    }
    if (action !== this.candidate) {
      this.candidate = action
      this.frames = 0
    }
    if (action && (++this.frames >= 2 || score >= 0.75)) {
      this.armed = false
      return action
    }
    return 0
  }
}

module.exports = { GestureGate, readAction, names }
