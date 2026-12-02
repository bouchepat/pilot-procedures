import type { Routes } from '@angular/router';

/** Every IFR procedure trainer. Add new procedures as sibling folders of holds/ and approaches/. */
export const IFR_PROCEDURE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'holds' },
  {
    path: 'holds',
    title: 'Holding practice',
    loadComponent: () => import('./holds/hold-trainer').then((m) => m.HoldTrainer),
  },
  {
    path: 'holds/history',
    title: 'Past holding flights',
    loadComponent: () => import('./holds/hold-history').then((m) => m.HoldHistory),
  },
  {
    path: 'approaches',
    title: 'Approach practice',
    loadComponent: () => import('./approaches/approach-trainer').then((m) => m.ApproachTrainer),
  },
  {
    path: 'approaches/history',
    title: 'Past approaches',
    loadComponent: () => import('./approaches/approach-history').then((m) => m.ApproachHistory),
  },
];
