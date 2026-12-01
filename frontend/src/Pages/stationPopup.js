export function stationPopup(name, document) {
  const label = document.createElement('strong');
  label.textContent = name;
  return label;
}
