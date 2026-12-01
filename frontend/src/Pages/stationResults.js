export function stationResults(elements, latitude, longitude) {
  if (!Array.isArray(elements)) throw new Error('Invalid station directory response');
  const radians = Math.PI / 180;
  return elements.flatMap(feature => {
    const { lat, lon } = feature.center || feature;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
    const a = Math.sin((lat - latitude) * radians / 2) ** 2 + Math.cos(latitude * radians) *
      Math.cos(lat * radians) * Math.sin((lon - longitude) * radians / 2) ** 2;
    return [{ id: feature.type + '/' + feature.id, lat, lon, name: feature.tags?.name || feature.tags?.['name:en'] || 'Unnamed police station',
      km: 12742 * Math.asin(Math.sqrt(Math.min(1, a))) }];
  }).sort((first, second) => first.km - second.km);
}
