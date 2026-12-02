import type { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Pilot',
    loadComponent: () => import('./home/home').then((m) => m.Home),
  },
  {
    path: 'ifr-procedures',
    loadChildren: () => import('./ifr-procedures/ifr-procedures.routes').then((m) => m.IFR_PROCEDURE_ROUTES),
  },
  { path: '**', redirectTo: '' },
];
