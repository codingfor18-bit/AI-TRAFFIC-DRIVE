// src/routes/api/traffic-alerts/+server.ts
import type { RequestHandler } from '@sveltejs/kit';
import { MAPMYINDIA_CLIENT_ID, MAPMYINDIA_CLIENT_SECRET } from '$env/static/private';

type RouteSummary = { distance: number; duration: number };
type RouteData = { polyline?: string; summary?: RouteSummary };
type Alert = { type: string; location: string; severity: string };

// --- In-memory token cache ---
let cachedToken: string | null = null;
let tokenExpiry: number | null = null;

async function fetchToken(): Promise<string> {
    if (cachedToken && tokenExpiry && Date.now() < tokenExpiry) return cachedToken;

    const response = await fetch('https://outpost.mapmyindia.com/api/security/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: MAPMYINDIA_CLIENT_ID,
            client_secret: MAPMYINDIA_CLIENT_SECRET
        })
    });

    const data: any = await response.json();

    if (!response.ok || !data.access_token)
        throw new Error(`Failed to fetch token: ${JSON.stringify(data)}`);

    cachedToken = data.access_token;
    tokenExpiry = Date.now() + (data.expires_in ?? 3600) * 1000;
    return cachedToken;
}

// --- Geocode function ---
async function geocode(place: string, token: string): Promise<string> {
    const res = await fetch(
        `https://atlas.mapmyindia.com/api/places/geocode?address=${encodeURIComponent(place)}`,
        { headers: { Authorization: `Bearer ${token}` } }
    );

    const data: any = await res.json();

    if (!res.ok || !data.copResults) {
        console.error('Geocode failed:', data);
        throw new Error(`Geocoding failed for "${place}"`);
    }

    // Handle both array and object responses
    const result = Array.isArray(data.copResults) ? data.copResults[0] : data.copResults;

    // Use latitude/longitude if present, otherwise fallback to eLoc
    const { latitude, longitude, eLoc } = result;
    if ((latitude && longitude) || eLoc) {
        return latitude && longitude ? `${latitude},${longitude}` : eLoc;
    }

    throw new Error(`Invalid geocode result for "${place}"`);
}

// --- Main GET handler ---
export const GET: RequestHandler = async ({ url }) => {
    try {
        const originPlace = url.searchParams.get('origin');
        const destinationPlace = url.searchParams.get('destination');

        if (!originPlace || !destinationPlace) {
            return new Response(JSON.stringify({ error: 'origin and destination are required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
            });
        }

        const token = await fetchToken();

        // Get coordinates or eLoc
        const origin = await geocode(originPlace, token);
        const destination = await geocode(destinationPlace, token);

        // Fetch route
        const routeRes = await fetch(
            `https://apis.mapmyindia.com/advancedmaps/v1/${MAPMYINDIA_CLIENT_ID}/route_adv/driving/${origin};${destination}?rtype=1&traffic=true`,
            { headers: { Authorization: `Bearer ${token}` } }
        );

        const routeData: any = await routeRes.json();

        if (!routeRes.ok) {
            return new Response(
                JSON.stringify({ error: 'Traffic API failed', details: routeData }),
                { status: routeRes.status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } }
            );
        }

        const route: RouteData = {
            polyline: routeData.routes?.[0]?.geometry,
            summary: {
                distance: routeData.routes?.[0]?.legs?.[0]?.distance ?? 0,
                duration: routeData.routes?.[0]?.legs?.[0]?.duration ?? 0
            }
        };

        const alerts: Alert[] =
            routeData?.routes?.[0]?.legs?.[0]?.traffic_speed_entry?.map((entry: any) => ({
                type: entry?.road_type ?? 'Traffic',
                location: entry?.start_point ?? 'Unknown location',
                severity: entry?.speed < 20 ? 'High' : entry?.speed < 40 ? 'Medium' : 'Low'
            })) ?? [];

        return new Response(
            JSON.stringify({ origin: originPlace, destination: destinationPlace, route, alerts }),
            { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } }
        );
    } catch (error: any) {
        console.error('❌ Server error:', error);
        return new Response(
            JSON.stringify({
                error: 'Unexpected server error',
                details: error?.message ?? String(error)
            }),
            {
                status: 500,
                headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
            }
        );
    }
};
