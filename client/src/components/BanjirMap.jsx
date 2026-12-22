import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const PPS_COLORS = {
  open: '#16a34a',
  full: '#dc2626',
  closed: '#64748b'
};

export default function BanjirMap({ ppsList, stations, selectedPpsId, onSelectPps }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);

  // Initialize OpenStreetMap once (StrictMode safe)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [4.2105, 101.9758], // Peninsular Malaysia overview
      zoom: 6
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Re-draw PPS & JPS river markers whenever data changes
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    // PPS relief centre markers
    ppsList.forEach((pps) => {
      const color = PPS_COLORS[pps.status] || '#2563eb';
      const isSelected = pps.ppsId === selectedPpsId;

      const marker = L.circleMarker([pps.lat, pps.lng], {
        radius: isSelected ? 12 : 9,
        color: isSelected ? '#0f172a' : '#ffffff',
        weight: isSelected ? 3 : 2,
        fillColor: color,
        fillOpacity: 0.9
      });

      const pct = pps.capacity > 0 ? Math.round((pps.occupants / pps.capacity) * 100) : 0;
      marker.bindPopup(
        `<strong>${pps.name}</strong><br/>` +
          `${pps.district}, ${pps.state}<br/>` +
          `Status: <b>${pps.status.toUpperCase()}</b><br/>` +
          `Occupants: ${pps.occupants} / ${pps.capacity} (${pct}%)<br/>` +
          `Active needs: ${pps.needs?.length || 0}`
      );

      marker.on('click', () => onSelectPps(pps.ppsId));
      marker.addTo(layer);
    });

    // JPS river level station markers
    stations.forEach((st) => {
      const isDanger = st.alertStatus === 'danger' || st.waterLevel >= st.dangerLevel;
      const marker = L.circleMarker([st.lat, st.lng], {
        radius: isDanger ? 10 : 7,
        color: isDanger ? '#7f1d1d' : '#1d4ed8',
        weight: 2,
        fillColor: isDanger ? '#ef4444' : '#38bdf8',
        fillOpacity: 0.85,
        dashArray: '3 3'
      });

      marker.bindPopup(
        `<strong>🌊 ${st.name}</strong><br/>` +
          `${st.district}, ${st.state}<br/>` +
          `Water Level: <b>${st.waterLevel} m</b> (Danger: ${st.dangerLevel} m)<br/>` +
          `Status: <b style="color:${isDanger ? '#dc2626' : '#0284c7'}">${(st.alertStatus || 'normal').toUpperCase()}</b>`
      );
      marker.addTo(layer);
    });
  }, [ppsList, stations, selectedPpsId, onSelectPps]);

  return (
    <div className="map-wrapper">
      <div ref={containerRef} className="leaflet-container-box" />
      <div className="map-legend">
        <span><i className="dot" style={{ background: '#16a34a' }} /> PPS Open</span>
        <span><i className="dot" style={{ background: '#dc2626' }} /> PPS Full</span>
        <span><i className="dot" style={{ background: '#64748b' }} /> PPS Closed</span>
        <span><i className="dot dot-river" /> JPS River (Normal)</span>
        <span><i className="dot dot-danger" /> JPS River (Danger)</span>
      </div>
    </div>
  );
}