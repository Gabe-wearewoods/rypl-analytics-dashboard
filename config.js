/*
 * Dashboard settings.
 * The data endpoint and the access key are passed in the iframe URL
 * (?api=...&k=...) from the password-protected Webflow page, so nothing
 * client-specific or secret lives in this public repository.
 */
window.RYPL_DASHBOARD = {
  timeZone: 'America/Edmonton',
  timeZoneLabel: 'MT',
  embedOrigin: 'https://www.ryplworks.com',
  defaultRange: '28d'
};
