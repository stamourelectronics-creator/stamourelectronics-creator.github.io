// Shared server-side IsaiahAI API for the website, mobile app, and desktop app.
// Provider keys stay in Netlify environment variables and are never shipped to clients.
window.ISAIAH_API_BASE_URL = window.ISAIAH_API_BASE_URL || "https://isaiah-ai-acel.netlify.app";
window.ISAIAHCLOUD_API_BASE_URL = window.ISAIAHCLOUD_API_BASE_URL || window.ISAIAH_API_BASE_URL;
