const SILENCE_THRESHOLD = 0.008;
const MIN_SPEECH_FRAMES = 6;

class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.speechFrameCount = 0;
  }

  process(inputs, _outputs, _parameters) {
    const input = inputs[0];
    if (input.length === 0) {
      return true;
    }

    const channelData = input[0];
    if (!channelData || channelData.length === 0) {
      return true;
    }

    let sumSquares = 0;
    for (let i = 0; i < channelData.length; i++) {
      const sample = channelData[i];
      sumSquares += sample * sample;
    }

    const rms = Math.sqrt(sumSquares / channelData.length);

    if (rms < SILENCE_THRESHOLD) {
      this.speechFrameCount = 0;
      return true;
    }

    this.speechFrameCount += 1;
    if (this.speechFrameCount < MIN_SPEECH_FRAMES) {
      return true;
    }

    this.port.postMessage({
      audioData: channelData
    });

    return true;
  }
}

registerProcessor('audio-processor', AudioProcessor);
