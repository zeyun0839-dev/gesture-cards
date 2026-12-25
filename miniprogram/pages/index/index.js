const { GestureGate, readAction, names } = require('./gesture')
const encodeJpeg = require('../../vendor/jpeg-js/encoder')
const sample = [
  { title: '开场', body: '大家好。今天我想聊聊，走进一座陌生城市时，怎样从一条街开始认识它。' },
  { title: '沿街观察', body: '先看街上的人在哪里停留。记录店铺、长椅和树荫的位置，再比较早晚有什么变化。' },
  { title: '分享发现', body: '选一个最意外的细节，用一张照片和一句话介绍它。' }
]
const defaultAddress = 'http://127.0.0.1:8765'
const maxFrameSide = 160
const minFrameIntervalMs = 100
const frameBoundary = 'gesture-cards-jpeg-frame-9f3e52cc'
const frameHead = Uint8Array.from(
  '--' + frameBoundary + '\r\nContent-Disposition: form-data; name="photo"; filename="frame.jpg"' +
  '\r\nContent-Type: image/jpeg\r\n\r\n', char => char.charCodeAt(0)
)
const frameTail = Uint8Array.from('\r\n--' + frameBoundary + '--\r\n', char => char.charCodeAt(0))

function resizeFrame(frame) {
  const scale = maxFrameSide / Math.max(frame.width, frame.height)
  if (scale >= 1) return frame

  const width = Math.max(1, Math.round(frame.width * scale))
  const height = Math.max(1, Math.round(frame.height * scale))
  const source = new Uint32Array(frame.data)
  const target = new Uint32Array(width * height)
  for (let y = 0; y < height; y += 1) {
    const row = Math.floor((y + 0.5) * frame.height / height) * frame.width
    for (let x = 0; x < width; x += 1) {
      const column = Math.floor((x + 0.5) * frame.width / width)
      target[y * width + x] = source[row + column]
    }
  }
  return { width, height, data: target.buffer }
}

function makeFrameUpload(cameraFrame) {
  const frame = resizeFrame(cameraFrame)
  const jpeg = encodeJpeg({
    width: frame.width,
    height: frame.height,
    data: new Uint8Array(frame.data)
  }, 82).data
  const body = new Uint8Array(frameHead.length + jpeg.length + frameTail.length)
  body.set(frameHead)
  body.set(jpeg, frameHead.length)
  body.set(frameTail, frameHead.length + jpeg.length)
  return body.buffer
}

function connectionHint(error) {
  const message = error && error.errMsg ? error.errMsg : ''
  if (/domain|合法域名/i.test(message)) return '微信拦截了服务域名。请在手机端右上角菜单打开调试。'
  if (/time\s*out|超时/i.test(message)) return '连接超时。请用手机浏览器访问服务地址加 /api/health。'
  return message || '请检查服务地址和手机网络。'
}

Page({
  data: {
    cards: sample, index: 0, camera: false, checking: false, editing: false,
    selecting: false, settings: false, address: defaultAddress,
    status: '等待操作', detail: '可手动翻页，也可开启相机。'
  },

  onLoad() {
    this.gate = new GestureGate()
    this.epoch = 0
    this.setData({
      cards: wx.getStorageSync('cards') || sample,
      address: wx.getStorageSync('address') || defaultAddress
    })
  },

  onHide() { this.stop() },
  onUnload() { this.stop(false) },

  step(delta) {
    const { index, cards } = this.data
    const next = Math.max(0, Math.min(index + delta, cards.length - 1))
    if (next !== index) this.setData({ index: next })
    return next !== index
  },
  previous() { this.step(-1) },
  forward() { this.step(1) },

  toggleCamera() {
    if (this.data.camera || this.data.checking) {
      this.stop()
      return
    }
    const epoch = ++this.epoch
    this.setData({ checking: true, status: '正在连接后端', detail: '' })
    this.request = wx.request({
      url: this.data.address + '/api/health', timeout: 12000,
      success: ({ statusCode, data }) => {
        if (epoch !== this.epoch) return
        if (statusCode === 200 && data.ready) {
          this.gate.reset()
          this.setData({ checking: false, camera: true, status: '正在开启相机' })
        } else {
          this.stop(true, '后端未就绪', '服务返回 HTTP ' + statusCode + '，请核对完整服务地址。')
        }
      },
      fail: error => {
        if (epoch === this.epoch) this.stop(true, '连接失败', connectionHint(error))
      }
    })
  },

  cameraReady() {
    if (!this.data.camera || this.listener) return
    const camera = wx.createCameraContext()
    const epoch = this.epoch
    this.lastFrame = 0
    this.frameFailures = 0
    this.retryAfter = 0
    this.frameTimeout = setTimeout(() => {
      if (epoch === this.epoch) this.stop(true, '相机没有返回画面', '可用真机调试或选择手势照片。')
    }, 5000)
    this.listener = camera.onCameraFrame(cameraFrame => {
      const now = Date.now()
      if (epoch !== this.epoch || this.busy || now < this.retryAfter ||
          now - this.lastFrame < minFrameIntervalMs) return
      clearTimeout(this.frameTimeout)
      this.busy = true
      this.lastFrame = now
      this.request = wx.request({
        url: this.data.address + '/api/gesture',
        method: 'POST', data: makeFrameUpload(cameraFrame), timeout: 12000,
        header: { 'content-type': 'multipart/form-data; boundary=' + frameBoundary },
        success: ({ statusCode, data }) => {
          if (epoch !== this.epoch) return
          if (statusCode === 200) {
            this.frameFailures = 0
            this.showResult(data, true)
          } else if (statusCode >= 500) {
            this.retryFrame('识别服务暂时不可用。')
          } else {
            this.stop(true, '识别失败', data.message || '请查看后端日志。')
          }
        },
        fail: error => {
          if (epoch === this.epoch) this.retryFrame(connectionHint(error))
        },
        complete: () => { if (epoch === this.epoch) this.busy = false }
      })
    })
    this.listener.start({
      success: () => {
        if (epoch === this.epoch && !this.busy) {
          this.setData({ status: '等待手势', detail: '请把一只手完整放进画面。' })
        }
      },
      fail: () => { if (epoch === this.epoch) this.cameraError() }
    })
  },

  retryFrame(detail) {
    this.gate.breakSequence()
    this.frameFailures += 1
    if (this.frameFailures >= 3) {
      this.stop(true, '后端连接中断', detail)
      return
    }
    this.retryAfter = Date.now() + this.frameFailures * 500
    this.setData({ status: '画面传输不稳，正在重试', detail: '相机仍在运行。' })
  },

  cameraError() {
    if (this.data.camera) this.stop(true, '相机不可用', '请检查微信相机权限，或选择手势照片。')
  },

  stop(update = true, status = '等待操作', detail = '可手动翻页，也可开启相机。') {
    this.epoch += 1
    clearTimeout(this.frameTimeout)
    if (this.listener) this.listener.stop()
    if (this.request) this.request.abort()
    this.listener = null
    this.request = null
    this.busy = false
    if (update) this.setData({ camera: false, checking: false, selecting: false, status, detail })
  },

  choosePhoto() {
    this.stop()
    this.setData({ selecting: true })
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: ['album'], sizeType: ['compressed'],
      success: ({ tempFiles }) => this.uploadPhoto(tempFiles[0].tempFilePath),
      fail: () => this.setData({ selecting: false })
    })
  },

  uploadPhoto(filePath) {
    const epoch = ++this.epoch
    this.setData({ selecting: true, status: '正在识别照片', detail: '' })
    this.request = wx.uploadFile({
      url: this.data.address + '/api/gesture',
      filePath, name: 'photo', timeout: 8000,
      success: ({ statusCode, data }) => {
        if (epoch !== this.epoch) return
        let result
        try { result = JSON.parse(data) } catch (_) { result = {} }
        if (statusCode === 200) this.showResult(result, false)
        else this.setData({ status: '识别失败', detail: result.message || '请检查后端服务。' })
      },
      fail: () => {
        if (epoch === this.epoch) this.setData({ status: '连接失败', detail: '请检查服务地址。' })
      },
      complete: () => { if (epoch === this.epoch) this.setData({ selecting: false }) }
    })
  },

  showResult(result, live) {
    const action = readAction(result)
    const move = live ? this.gate.accept(action, result.score) : action
    let status = result.hand ? '等待有效手势' : '未检测到手'
    let detail = live ? '伸出拇指并稍作停留。' : '请选择手部清晰的拇指手势照片。'
    if (action) {
      status = names[result.label] + ' · ' + Math.round(result.score * 100) + '%'
      detail = '保持手势片刻。'
    }
    if (move) {
      const changed = this.step(move)
      detail = changed ? (move > 0 ? '已翻到下一张' : '已翻到上一张')
        : (move > 0 ? '已是最后一张' : '已是第一张')
      if (live) detail += '，请放下手再继续。'
    } else if (live && !this.gate.armed) {
      detail = '请放下手，等待下一次翻页。'
    }
    this.setData({ status, detail })
  },

  toggleSettings() {
    this.setData({ settings: !this.data.settings, addressDraft: this.data.address })
  },
  changeAddress(event) { this.setData({ addressDraft: event.detail.value }) },
  saveAddress() {
    const address = this.data.addressDraft.trim().replace(/\/+$/, '')
    if (!/^https?:\/\/[^/\s?#@]+(?:\/[a-z0-9_-]+)?$/i.test(address)) {
      wx.showToast({ title: '请输入完整的服务地址', icon: 'none' })
      return
    }
    this.stop()
    wx.setStorageSync('address', address)
    this.setData({ address, settings: false })
  },

  editCard() {
    this.stop()
    const { title, body } = this.data.cards[this.data.index]
    this.setData({ editing: true, titleDraft: title, bodyDraft: body })
  },
  addCard() {
    if (this.data.cards.length >= 20) {
      wx.showToast({ title: '最多保存 20 张卡片', icon: 'none' })
      return
    }
    this.stop()
    this.setData({ editing: true, adding: true, titleDraft: '', bodyDraft: '' })
  },
  changeTitle(event) { this.setData({ titleDraft: event.detail.value }) },
  changeBody(event) { this.setData({ bodyDraft: event.detail.value }) },
  closeEditor() { this.setData({ editing: false, adding: false }) },
  saveCard() {
    const { adding, index, titleDraft, bodyDraft } = this.data
    const title = titleDraft.trim()
    const body = bodyDraft.trim()
    if (!title || !body) {
      wx.showToast({ title: '请填写标题和正文', icon: 'none' })
      return
    }
    const cards = this.data.cards.slice()
    const target = adding ? cards.length : index
    cards[target] = { title, body }
    wx.setStorageSync('cards', cards)
    this.setData({ cards, index: target })
    this.closeEditor()
  },
  deleteCard() {
    const { cards, index } = this.data
    if (cards.length <= 1) return
    wx.showModal({
      title: '删除这张提示卡？',
      success: ({ confirm }) => {
        if (!confirm) return
        const updated = cards.filter((_, i) => i !== index)
        wx.setStorageSync('cards', updated)
        this.setData({ cards: updated, index: Math.min(index, updated.length - 1) })
        this.closeEditor()
      }
    })
  }
})
