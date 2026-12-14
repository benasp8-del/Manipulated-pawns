(function () {
  'use strict';

  const views = Array.from(document.querySelectorAll('[data-view]'));
  const routeHashes = { home: '#hem', reader: '#screen-reading', training: '#traning', gpt: '#manipulated-gpt', learning: '#learning-center', settings: '#installningar' };
  const storageKey = 'manipulated-pawns-settings';
  const defaults = { highContrast: false, reduceMotion: false };
  const settings = loadSettings();
  let currentRoute = 'home';

  function loadSettings() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || '{}');
      return { highContrast: saved.highContrast === true, reduceMotion: saved.reduceMotion === true };
    } catch (error) {
      return { ...defaults };
    }
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(settings));
    } catch (error) {
      // Settings still apply for the current page if storage is unavailable.
    }
  }

  function applySettings() {
    document.documentElement.classList.toggle('high-contrast', settings.highContrast);
    document.documentElement.classList.toggle('reduce-motion', settings.reduceMotion);
    updateSwitch('contrast-toggle', settings.highContrast);
    updateSwitch('motion-toggle', settings.reduceMotion);
  }

  function updateSwitch(id, isOn) {
    const button = document.getElementById(id);
    if (!button) return;
    button.setAttribute('aria-checked', String(isOn));
    const stateLabel = button.querySelector('.switch-state');
    if (stateLabel) stateLabel.textContent = isOn ? 'På' : 'Av';
  }

  function routeFromHash() {
    const match = Object.entries(routeHashes).find(([, hash]) => hash === window.location.hash);
    return match ? match[0] : 'home';
  }

  function renderRoute(route) {
    if (!Object.hasOwn(routeHashes, route)) route = 'home';
    currentRoute = route;
    if (!['reader', 'training', 'gpt', 'learning'].includes(route)) window.stopScreenReader?.();
    views.forEach(view => {
      const visible = view.dataset.view === route;
      view.hidden = !visible;
      view.classList.toggle('is-active', visible);
    });
    document.querySelectorAll('[data-route]').forEach(control => {
      if (control.tagName !== 'A') return;
      const active = control.dataset.route === route;
      if (control.matches('.nav-link, .mobile-nav a')) {
        control.classList.toggle('active', active);
        if (active) control.setAttribute('aria-current', 'page');
        else control.removeAttribute('aria-current');
      }
    });
    window.scrollTo({ top: 0, behavior: settings.reduceMotion ? 'instant' : 'smooth' });
    document.dispatchEvent(new CustomEvent('mp-route', { detail: route }));
  }

  function navigate(route, options) {
    if (!Object.hasOwn(routeHashes, route)) return;
    const shouldPush = !options || options.push !== false;
    if (shouldPush && route !== currentRoute) {
      try {
        window.history.pushState({ route }, '', routeHashes[route]);
      } catch (error) {
        window.location.hash = routeHashes[route];
      }
    }
    renderRoute(route);
  }

  window.openTrainingPosition = fen => {
    window.loadTrainingFen(fen);
    navigate('training');
  };
  window.openChessCoach = () => navigate('gpt');

  document.addEventListener('click', event => {
    const routeControl = event.target.closest('[data-route]');
    if (routeControl) {
      event.preventDefault();
      navigate(routeControl.dataset.route);
      return;
    }

    if (event.target.closest('#contrast-toggle')) {
      settings.highContrast = !settings.highContrast;
      saveSettings();
      applySettings();
      return;
    }

    if (event.target.closest('#motion-toggle')) {
      settings.reduceMotion = !settings.reduceMotion;
      saveSettings();
      applySettings();
      return;
    }

    if (event.target.closest('#reset-settings')) {
      settings.highContrast = defaults.highContrast;
      settings.reduceMotion = defaults.reduceMotion;
      saveSettings();
      applySettings();
    }
  });

  window.addEventListener('popstate', () => navigate(routeFromHash(), { push: false }));
  window.addEventListener('hashchange', () => navigate(routeFromHash(), { push: false }));

  applySettings();
  renderRoute(routeFromHash());
}());



