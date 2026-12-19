import type { MorningFeedback, RoomProfile } from './types.js';

/**
 * Morning-feedback calibration. Amma (or family) taps one of three buttons;
 * the room's heat-loss correction moves a little, with a shrinking step as
 * evidence accumulates. Bounded so one odd night cannot wreck the model.
 */
export function calibrateFromFeedback(
  room: RoomProfile,
  feedback: MorningFeedback,
  predictedMinBedC: number,
): { room: RoomProfile; explanation: string } {
  const step = 0.09 / Math.sqrt(room.calibrationNights + 1);
  let factor = room.calibrationFactor;
  let explanation: string;
  if (feedback === 'thand-lagi') {
    factor *= 1 + step; // room loses heat faster than we thought
    explanation = `Thand lagi, though we predicted ${predictedMinBedC}°C. Khayal now assumes this room loses heat a little faster.`;
  } else if (feedback === 'zyada-garam') {
    factor *= 1 - step;
    explanation = `Zyada garam, though we predicted ${predictedMinBedC}°C. Khayal now assumes this room holds heat a little better.`;
  } else {
    factor += (1 - factor) * 0.25; // prediction matched feeling: relax toward 1
    explanation = `Theek tha, as predicted (${predictedMinBedC}°C). Khayal's model of this room is settling.`;
  }
  factor = Math.min(1.5, Math.max(0.65, factor));
  return {
    room: {
      ...room,
      calibrationFactor: Math.round(factor * 1000) / 1000,
      calibrationNights: room.calibrationNights + 1,
    },
    explanation,
  };
}

/**
 * Calibrate from a real thermometer reading near the bed at dawn, the
 * "Measured" path (Vayu labelled Live / Estimate / Measured). A ₹200 digital
 * thermometer beats a feeling: the error moves the heat-loss factor in
 * proportion, with a step that shrinks as evidence accumulates, bounded.
 * Readings outside a plausible indoor range are refused, never guessed at.
 */
export function calibrateFromMeasurement(
  room: RoomProfile,
  measuredMinC: number,
  predictedMinC: number,
): { room: RoomProfile; explanation: string; errorC: number; accepted: boolean } {
  if (!Number.isFinite(measuredMinC) || measuredMinC < -5 || measuredMinC > 35) {
    return {
      room, errorC: 0, accepted: false,
      explanation: `A reading of ${measuredMinC}°C is not a plausible bedroom temperature; Khayal did not use it.`,
    };
  }
  const errorC = Math.round((measuredMinC - predictedMinC) * 10) / 10;
  const step = 1 / Math.sqrt(room.calibrationNights + 1);
  // Colder than predicted -> the room loses heat faster -> raise the factor.
  const change = Math.max(-0.15, Math.min(0.15, -errorC * 0.07 * step));
  const factor = Math.min(1.5, Math.max(0.65, room.calibrationFactor * (1 + change)));
  const explanation = Math.abs(errorC) < 0.3
    ? `Measured ${measuredMinC}°C against ${predictedMinC}°C predicted. That is within 0.3°C, so nothing changes.`
    : errorC < 0
      ? `Measured ${measuredMinC}°C, ${Math.abs(errorC)}°C colder than predicted. Khayal now assumes this room loses heat faster.`
      : `Measured ${measuredMinC}°C, ${errorC}°C warmer than predicted. Khayal now assumes this room holds heat better.`;
  return {
    room: {
      ...room,
      calibrationFactor: Math.round(factor * 1000) / 1000,
      calibrationNights: room.calibrationNights + 1,
    },
    explanation, errorC, accepted: true,
  };
}
