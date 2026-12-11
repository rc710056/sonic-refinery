export const DB_FLOOR = -120;

export function linearToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 1e-6) return DB_FLOOR;
  return Math.max(DB_FLOOR, 20 * Math.log10(linear));
}

export function powerToDb(power: number): number {
  if (!Number.isFinite(power) || power <= 1e-12) return DB_FLOOR;
  return Math.max(DB_FLOOR, 10 * Math.log10(power));
}

export function createHannWindow(size: number): Float32Array {
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / size));
  }
  return win;
}

/**
 * In-place Radix-2 Cooley-Tukey FFT.
 * `real` and `imag` must have power-of-two length N.
 */
export function fftInPlace(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  if (n <= 1 || (n & (n - 1)) !== 0) {
    throw new Error(`FFT size must be a power of 2 >= 2, got ${n}`);
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      const ti = imag[i];
      real[i] = real[j];
      imag[i] = imag[j];
      real[j] = tr;
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  // Butterfly stages
  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const angleStep = (-2 * Math.PI) / size;
    const wStepReal = Math.cos(angleStep);
    const wStepImag = Math.sin(angleStep);

    for (let start = 0; start < n; start += size) {
      let wReal = 1;
      let wImag = 0;
      for (let k = 0; k < halfSize; k++) {
        const evenIdx = start + k;
        const oddIdx = evenIdx + halfSize;

        const oddReal = real[oddIdx] * wReal - imag[oddIdx] * wImag;
        const oddImag = real[oddIdx] * wImag + imag[oddIdx] * wReal;

        real[oddIdx] = real[evenIdx] - oddReal;
        imag[oddIdx] = imag[evenIdx] - oddImag;
        real[evenIdx] += oddReal;
        imag[evenIdx] += oddImag;

        const nextWReal = wReal * wStepReal - wImag * wStepImag;
        wImag = wReal * wStepImag + wImag * wStepReal;
        wReal = nextWReal;
      }
    }
  }
}

/**
 * In-place Inverse FFT matching `fftInPlace` (divides by N).
 */
export function ifftInPlace(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  for (let i = 0; i < n; i++) {
    imag[i] = -imag[i];
  }
  fftInPlace(real, imag);
  const invN = 1 / n;
  for (let i = 0; i < n; i++) {
    real[i] *= invN;
    imag[i] = -imag[i] * invN;
  }
}
