import {mountStatus, $, esc} from './ui.js';
const routes = {
  '': () => import('./views/home.js'), countries: () => import('./views/countries.js'), weather: () => import('./views/weather.js'), dogs: () => import('./views/dogs.js'), loans: () => import('./views/loans.js'),
  'ab-test': () => import('./views/abtest.js'), explore: () => import('./views/explorer.js'), about: () => import('./views/about.js'),
};
const TITLES = {countries: 'Countries', weather: 'Weather trends', dogs: 'WeRateDogs', loans: 'Prosper loans', 'ab-test': 'A/B test', explore: 'Your CSV', about: 'About'};
let token = 0;
async function render() {
  const key = location.hash.replace(/^#\/?/, '').split('?')[0], app = $('#app'), my = ++token;
  document.querySelectorAll('#nav a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#/' + key));
  document.title = (TITLES[key] ? TITLES[key] + ' | ' : '') + 'Data Analyst Lab';
  const load = routes[key] || routes[''];
  try {
    const mod = await load(); if (my !== token) return;
    app.innerHTML = ''; window.scrollTo(0, 0);
    await mod.mount(app);
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="banner error" role="alert"><span>This page failed to load: ${esc(e.message)}. Reload to try again.</span></div>`;
  }
}
mountStatus($('#status'));
addEventListener('hashchange', render); render();
