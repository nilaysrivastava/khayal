/**
 * Cities Khayal can fetch live weather for (city-centre coordinates,
 * approximate). Winter cold at night is a north-Indian problem first, so the
 * list leans north. Coordinates are public geography, not user location:
 * Khayal never asks for or tracks Amma's location.
 */
export interface City { name: string; latitude: number; longitude: number }

export const CITIES: City[] = [
  { name: 'Lucknow', latitude: 26.85, longitude: 80.95 },
  { name: 'Delhi', latitude: 28.61, longitude: 77.21 },
  { name: 'Kanpur', latitude: 26.45, longitude: 80.33 },
  { name: 'Prayagraj', latitude: 25.44, longitude: 81.85 },
  { name: 'Varanasi', latitude: 25.32, longitude: 82.97 },
  { name: 'Gorakhpur', latitude: 26.76, longitude: 83.37 },
  { name: 'Agra', latitude: 27.18, longitude: 78.01 },
  { name: 'Meerut', latitude: 28.98, longitude: 77.71 },
  { name: 'Bareilly', latitude: 28.37, longitude: 79.43 },
  { name: 'Patna', latitude: 25.59, longitude: 85.14 },
  { name: 'Ranchi', latitude: 23.34, longitude: 85.31 },
  { name: 'Jaipur', latitude: 26.91, longitude: 75.79 },
  { name: 'Chandigarh', latitude: 30.73, longitude: 76.78 },
  { name: 'Ludhiana', latitude: 30.9, longitude: 75.85 },
  { name: 'Amritsar', latitude: 31.63, longitude: 74.87 },
  { name: 'Dehradun', latitude: 30.32, longitude: 78.03 },
  { name: 'Shimla', latitude: 31.1, longitude: 77.17 },
  { name: 'Jammu', latitude: 32.73, longitude: 74.86 },
  { name: 'Srinagar', latitude: 34.08, longitude: 74.8 },
  { name: 'Gwalior', latitude: 26.22, longitude: 78.18 },
  { name: 'Bhopal', latitude: 23.26, longitude: 77.41 },
  { name: 'Indore', latitude: 22.72, longitude: 75.86 },
  { name: 'Ahmedabad', latitude: 23.02, longitude: 72.57 },
  { name: 'Kolkata', latitude: 22.57, longitude: 88.36 },
  { name: 'Guwahati', latitude: 26.14, longitude: 91.74 },
];

/** Coordinates for a room: its own, else its city's, else null (no guessing). */
export function coordsForRoom(room: { city: string; latitude?: number; longitude?: number }): City | null {
  if (typeof room.latitude === 'number' && typeof room.longitude === 'number'
    && Number.isFinite(room.latitude) && Number.isFinite(room.longitude)) {
    return { name: room.city, latitude: room.latitude, longitude: room.longitude };
  }
  const key = room.city.trim().toLowerCase();
  return CITIES.find((c) => c.name.toLowerCase() === key) ?? null;
}
