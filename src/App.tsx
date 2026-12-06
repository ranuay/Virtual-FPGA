// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

import { useEffect, useState } from 'react';
import { Workbench } from './components/workbench';
import { LandingPage } from './components/home/LandingPage';
import ComponentGallery from './ComponentGallery';
import { routeOf } from './routes';

/**
 * Entry point. The landing page (components/home) is the front door and the
 * workbench (DesignResources/WorkBench.png) is behind `#/lab`; the
 * per-component gallery used by the Design_Description.md § 7
 * visual-verification workflow stays reachable at `#gallery` rather than being
 * deleted. `routes.ts` owns the hash-to-page mapping.
 */
export default function App() {
  const [route, setRoute] = useState(() => routeOf(window.location.hash));

  useEffect(() => {
    const onHashChange = () => setRoute(routeOf(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  if (route === 'gallery') return <ComponentGallery />;
  if (route === 'lab') return <Workbench />;
  return <LandingPage />;
}
