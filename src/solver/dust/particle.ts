import physics from '../../../config/physics.json';

const { air, dust: dcfg } = physics;
export function settleSpeed(cls: number): number {
  const d = dcfg.diameterM[cls], cc = 1 + (2.52 * dcfg.meanFreePathM) / d;
  return (dcfg.rhoP * d * d * air.g * cc) / (18 * dcfg.mu);
}
// Elektr harakatchanligi Z = n e Cc / (3 pi mu d); n = Boltsman muvozanatidagi o'rtacha |zaryad| = sqrt(2 / pi) sqrt(d kB T / (2 kE e^2)) (Hinds, 1999)
export function mobility(cls: number): number {
  const d = dcfg.diameterM[cls], { e, kB, kE, tK } = dcfg.electro, n = Math.sqrt(2 / Math.PI) * Math.sqrt((d * kB * tK) / (2 * kE * e * e));
  return (n * e * (1 + (2.52 * dcfg.meanFreePathM) / d)) / (3 * Math.PI * dcfg.mu * d);
}
