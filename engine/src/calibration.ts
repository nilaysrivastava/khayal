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
