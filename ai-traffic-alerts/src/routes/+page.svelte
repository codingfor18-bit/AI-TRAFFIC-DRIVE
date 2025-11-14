<script lang="ts">
  import { onMount } from 'svelte';
  import type { Map as LeafletMap, LayerGroup } from 'leaflet';
  import * as polyline from '@mapbox/polyline';

  type Alert = { type: string; location: string; severity: string };
  type RouteSummary = { distance: number; duration: number };
  type RouteData = { polyline?: string; summary?: RouteSummary };

  let origin = '';
  let destination = '';
  let route: RouteData | null = null;
  let alerts: Alert[] = [];

  let map: LeafletMap;
  let routeLayer: LayerGroup;

  let voices: SpeechSynthesisVoice[] = [];
  let selectedVoiceName = '';
  let rate = 1;

  // --- Initialize map and voices ---
  onMount(async () => {
    try {
      const L = (await import('leaflet')).default;
      await import('leaflet/dist/leaflet.css');

      map = L.map('map').setView([28.6139, 77.209], 12);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
      }).addTo(map);

      routeLayer = L.layerGroup().addTo(map);

      // --- Load voices for TTS ---
      voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) selectedVoiceName = voices[0].name;

      window.speechSynthesis.onvoiceschanged = () => {
        voices = window.speechSynthesis.getVoices();
        if (!selectedVoiceName && voices.length > 0) selectedVoiceName = voices[0].name;
        console.log('Voices loaded:', voices.map(v => v.name));
      };
    } catch (err) {
      console.error('Map initialization failed:', err);
    }
  });

  // --- Text-to-Speech ---
  function speak(msg: string) {
    if (!voices || voices.length === 0) {
      console.warn('No voices available for TTS');
      return;
    }
    const utter = new SpeechSynthesisUtterance(msg);
    utter.voice = voices.find(v => v.name === selectedVoiceName) || voices[0];
    utter.rate = rate;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
  }

  // --- Draw route on map ---
  async function drawRoute(routeData: RouteData | null) {
    if (!map || !routeData) return;

    try {
      const L = (await import('leaflet')).default;
      routeLayer.clearLayers();

      if (!routeData.polyline) {
        console.warn('No polyline data to draw');
        return;
      }

      const latlngs = polyline.decode(routeData.polyline).map(
        ([lat, lng]) => [lat, lng] as [number, number]
      );

      const poly = L.polyline(latlngs, { color: 'blue', weight: 5 }).addTo(routeLayer);
      map.fitBounds(poly.getBounds());

      if (latlngs.length > 0) {
        L.marker(latlngs[0], { title: 'Origin' }).addTo(routeLayer);
        L.marker(latlngs[latlngs.length - 1], { title: 'Destination' }).addTo(routeLayer);
      }
    } catch (err) {
      console.error('Draw route error:', err);
    }
  }

// --- Fetch route + alerts ---
async function fetchRoute() {
  if (!origin || !destination) {
    alert('Please enter both origin and destination');
    return;
  }

  try {
    const res = await fetch(
      `/api/traffic-alerts?origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}`
    );

    const data = await res.json();
    console.log('Route API response:', data);

    if (!res.ok || data.error) {
      alert(`Error: ${data.error || 'Failed to fetch route'}`);
      return;
    }

    route = data.route;
    alerts = data.alerts ?? [];

    await drawRoute(route);

    alerts.forEach(a => speak(`${a.type} at ${a.location}. Severity: ${a.severity}`));
  } catch (err) {
    console.error('Fetch route error:', err);
    alert('Unable to fetch route. Check console for details.');
  }
}

</script>

<style>
  #map { height: 400px; width: 100%; border-radius: 8px; margin-bottom: 1rem; }
</style>

<h1 class="text-2xl font-bold mb-4">🚦 AI Traffic Assistant</h1>

<div class="flex gap-2 mb-4">
  <input placeholder="Origin" bind:value={origin} class="border p-2 rounded w-1/2" />
  <input placeholder="Destination" bind:value={destination} class="border p-2 rounded w-1/2" />
  <button on:click={fetchRoute} class="bg-green-600 text-white px-4 py-2 rounded">Find Route</button>
</div>

<div id="map"></div>

{#if route?.summary}
  <div class="bg-gray-200 p-3 rounded mb-4">
    <p>🛣️ Distance: {route.summary.distance} km</p>
    <p>⏱️ Duration: {Math.round(route.summary.duration / 60)} mins</p>
  </div>
{/if}

{#if alerts.length > 0}
  <h2 class="text-xl font-semibold mb-2">Traffic Alerts</h2>
  <ul class="space-y-2">
    {#each alerts as alert}
      <li class="bg-gray-100 p-3 rounded flex justify-between items-center shadow">
        <div>
          <strong>{alert.type}</strong> at {alert.location} — <span class="text-red-500">{alert.severity}</span>
        </div>
        <button on:click={() => speak(`${alert.type} at ${alert.location}. Severity: ${alert.severity}`)}
                class="bg-blue-500 text-white px-3 py-1 rounded hover:bg-blue-600">
          🔊 Play
        </button>
      </li>
    {/each}
  </ul>
{:else if route}
  <p class="text-gray-500">✅ No major traffic alerts on this route.</p>
{/if}
