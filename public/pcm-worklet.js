// AudioWorklet: mono Float32 → 16 kHz Int16 chunks of ~100 ms, posted to the main thread.
class PcmWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.buf = new Int16Array(1600);
    this.len = 0;
    this.pos = 0; // fractional read position for resampling
    this.carry = new Float32Array(0);
    this.level = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const data = new Float32Array(this.carry.length + ch.length);
    data.set(this.carry, 0);
    data.set(ch, this.carry.length);
    let p = this.pos;
    while (p + 1 < data.length) {
      const i = Math.floor(p);
      const f = p - i;
      const s = data[i] * (1 - f) + data[i + 1] * f;
      const a = Math.abs(s);
      if (a > this.level) this.level = a;
      const v = Math.max(-1, Math.min(1, s));
      this.buf[this.len++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (this.len === this.buf.length) {
        this.port.postMessage({ pcm: this.buf.buffer, level: this.level }, [this.buf.buffer]);
        this.buf = new Int16Array(1600);
        this.len = 0;
        this.level = 0;
      }
      p += this.ratio;
    }
    const keepFrom = Math.floor(p);
    this.carry = data.slice(keepFrom);
    this.pos = p - keepFrom;
    return true;
  }
}
registerProcessor("pcm-worklet", PcmWorklet);
