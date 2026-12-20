const paths = {
  album: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.2"/><path d="M3 17l5-5 3 3 5-5 5 5"/>',
  backup: '<path d="M6 18H5a4.5 4.5 0 0 1-.5-9A7.5 7.5 0 0 1 19 8.5a5 5 0 0 1-.5 9.5H18M12 21V10m-4 4 4-4 4 4"/>',
  manual: '<path d="M3 6h10m4 0h4M3 12h4m4 0h10M3 18h10m4 0h4"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="18" r="2"/>',
  camera: '<path d="M3 7h4l2-3h6l2 3h4q1 0 1 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 1-2z"/><circle cx="12" cy="13" r="4"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  spark: '<path fill="currentColor" stroke="none" d="M10 3C8 11 8 11 0 13c8 2 8 2 10 10 2-8 2-8 10-10-8-2-8-2-10-10M19 0c-1 4-1 4-5 5 4 1 4 1 5 5 1-4 1-4 5-5-4-1-4-1-5-5"/>',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('phone-icon');
  svg.innerHTML = paths[name];
  return svg;
}
