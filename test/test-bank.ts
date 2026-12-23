import { BasicSoundBank, SoundBankLoader } from "spessasynth_core"

/** Three presets that share one sample */
export async function createTestBank() {
  await BasicSoundBank.ready
  const original = SoundBankLoader.fromArrayBuffer(
    BasicSoundBank.getSampleSoundBankFile(),
  )
  const preset = original.presets[0]
  if (preset === undefined) {
    throw new Error("The sample bank is empty")
  }
  const bank = new BasicSoundBank("sf2")
  for (const [name, bankMSB, program, isGMGSDrum] of [
    ["Lead", 0, 5, false],
    ["Lead 2", 3, 7, false],
    ["Kit", 0, 8, true],
  ] as const) {
    Object.assign(bank.clonePreset(preset), {
      name,
      bankMSB,
      program,
      isGMGSDrum,
    })
  }
  const sine = (length: number) =>
    Float32Array.from({ length }, (_, i) => Math.sin(i / 20) / 2)
  bank.samples.forEach((sample, i) => {
    sample.setAudioData(sine(i === 0 ? 44100 : 500), 44100)
    sample.loopStart = 0
    sample.loopEnd = 500
  })
  return new Uint8Array(bank.writeSF2())
}
