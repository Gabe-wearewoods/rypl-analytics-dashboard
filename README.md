# Rypl | Website analytics dashboard

Front end of the live website analytics dashboard for ryplworks.com, built by Woods.

- Hosted on GitHub Pages and embedded in a password-protected page on ryplworks.com.
- Data comes from a Google Apps Script web app (GA4 Data API, GA4 Admin API, LinkedIn Community Management API) that refreshes every hour.
- The data endpoint and access key are passed in the iframe URL (`?api=...&k=...`). This repository holds no keys and no client data.
- For a local preview with generated sample data, serve the folder and open `index.html?data=<path to sample.json>`.

Files: `index.html`, `styles.css`, `app.js`, `config.js`.
