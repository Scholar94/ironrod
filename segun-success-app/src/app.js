// Loads the checked-in, gzip-compressed application module without requiring a build step.
async function inflateText(path) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(`Unable to load ${path} (${response.status})`);
  const encoded = (await response.text()).trim();
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  if (!('DecompressionStream' in window)) throw new Error('This browser does not support gzip module loading. Please update your browser.');
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
try {
  await import(new URL('./firebase-config.js', import.meta.url));
  let source = await inflateText('./app-source.gz.b64');
  const placeholder = "const firebaseConfig = { apiKey: 'REPLACE_WITH_FIREBASE_API_KEY', authDomain: 'REPLACE_WITH_PROJECT.firebaseapp.com', projectId: 'REPLACE_WITH_PROJECT_ID', appId: 'REPLACE_WITH_APP_ID' };";
  if (!source.includes(placeholder)) throw new Error('The app Firebase configuration hook could not be found.');
  source = source.replace(placeholder, 'const firebaseConfig = window.SEGUN_SUCCESS_FIREBASE_CONFIG;');
  const moduleUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  await import(moduleUrl);
  // Keep the object URL alive while the module is active.
} catch (error) {
  console.error(error);
  const target = document.querySelector('#page-content');
  if (target) target.innerHTML = '<div class="callout">The application module could not be loaded. Check that src/app-source.gz.b64 is present and that the site is served over HTTPS.</div>';
}
