/**
 * SCMath Teacher Tools — Public Browser-Only Configuration
 *
 * Leave these empty for local development or if Google Drive Picker is not yet configured.
 * When empty, the "Import from Google Drive" button displays a friendly setup-pending dialog
 * without throwing console or runtime errors.
 *
 * SECURITY NOTE:
 * Never store private client secrets or AI API keys in this file.
 * Only public browser-restricted OAuth Client IDs and domain-restricted Google Picker API Keys
 * belong here.
 */
window.SCMATH_CONFIG = Object.freeze({
  GOOGLE_CLIENT_ID: "",
  GOOGLE_API_KEY: ""
});
