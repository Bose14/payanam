import { useEffect } from 'react';
import { Marker, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import type { RouteOption } from '../services/api';
import { formatMinutes } from '../utils/format';

interface Props {
  options: RouteOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  /** Colour of the chosen road. */
  color?: string;
  /** Zoom the map to show every road when they load. Off for the ride screen, which follows the rider. */
  fit?: boolean;
}

function FitToRoutes({ options }: { options: RouteOption[] }) {
  const map = useMap();
  const key = options.map((o) => `${o.id}:${o.distanceKm}`).join('|');
  useEffect(() => {
    if (options.length === 0) return;
    const bounds = L.latLngBounds(options.flatMap((o) => o.coordinates));
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    // Only when the set of roads changes, not when one is picked.
  }, [key, map]);
  return null;
}

/** Every road on the map: the chosen one bold, the others grey and tappable, each with its travel time. */
export default function RouteLines({ options, selectedId, onSelect, color = '#3b82f6', fit = false }: Props) {
  if (options.length === 0) return null;
  const chosen = options.find((o) => o.id === selectedId) ?? options[0];
  const others = options.filter((o) => o.id !== chosen.id);

  const timeTag = (o: RouteOption, on: boolean, slot = 0) => {
    // Each road's time sits at a different point along it so the tags do not stack.
    const mid = o.coordinates[Math.floor(o.coordinates.length * (on ? 0.5 : slot === 0 ? 0.3 : 0.7))];
    const icon = L.divIcon({
      className: '',
      iconSize: [0, 0],
      html: `<div style="transform:translate(-50%,-50%);white-space:nowrap;padding:3px 8px;border-radius:10px;font-size:12px;font-weight:800;box-shadow:0 2px 6px rgba(0,0,0,.35);border:1.5px solid ${on ? color : '#9aa0a6'};background:${on ? color : '#fff'};color:${on ? '#fff' : '#202124'}">${formatMinutes(o.durationMin)}</div>`,
    });
    return <Marker key={`t-${o.id}`} position={mid} icon={icon} zIndexOffset={on ? 600 : 400} eventHandlers={{ click: () => onSelect(o.id) }} />;
  };

  return (
    <>
      {fit && <FitToRoutes options={options} />}
      {others.map((o) => (
        <Polyline key={o.id} positions={o.coordinates} pathOptions={{ color: '#8a9099', weight: 6, opacity: 0.75, lineCap: 'round', lineJoin: 'round' }}
          eventHandlers={{ click: () => onSelect(o.id) }} />
      ))}
      <Polyline key={`${chosen.id}-casing`} positions={chosen.coordinates} pathOptions={{ color: '#ffffff', weight: 10, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }} interactive={false} />
      <Polyline key={chosen.id} positions={chosen.coordinates} pathOptions={{ color, weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round' }} interactive={false} />
      {others.map((o, i) => timeTag(o, false, i))}
      {timeTag(chosen, true)}
    </>
  );
}
