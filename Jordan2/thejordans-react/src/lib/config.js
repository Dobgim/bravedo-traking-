const env = import.meta.env || {};

// Google Maps key used when none is saved in Admin → Settings.
export const GOOGLE_MAPS_API_KEY = (env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
