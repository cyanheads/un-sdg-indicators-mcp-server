/**
 * @fileoverview Regions and groups that the M49 columns do not spell out, written by hand, and the
 * lists that membership follows. The least developed, landlocked and small island groups are flags on
 * the M49 rows.
 *
 * Whoever changes rows of a list that is read by hand sets its date in `GROUP_SOURCES` too.
 *
 * @module data/area-groups
 */

import { M49_RETRIEVED } from './m49.generated.js';
import type { AreaGroupRow, GroupSourceRow } from './types.js';

export const GROUP_SOURCES = {
  m49: {
    name: 'the UNSD M49 table',
    retrieved: M49_RETRIEVED,
    url: 'https://unstats.un.org/unsd/methodology/m49/overview/',
  },
  sdg: {
    name: 'the SDG regional groupings',
    retrieved: '2026-12-23',
    url: 'https://unstats.un.org/sdgs/indicators/regional-groups/',
  },
  eu: {
    name: "the EU's list of its countries",
    retrieved: '2026-12-23',
    url: 'https://european-union.europa.eu/principles-countries-history/eu-countries_en',
  },
} as const satisfies Record<string, GroupSourceRow>;

export const AREA_GROUPS: readonly AreaGroupRow[] = [
  // Regions that the SDG reports combine from M49 ones.
  { m49: '62', kind: 'region', source: 'sdg', members: { of: ['143', '34'] } },
  { m49: '513', kind: 'region', source: 'sdg', members: { of: ['150', '21'] } },
  { m49: '543', kind: 'region', source: 'sdg', members: { of: ['54', '57', '61'] } },
  { m49: '747', kind: 'region', source: 'sdg', members: { of: ['15', '145'] } },
  { m49: '753', kind: 'region', source: 'sdg', members: { of: ['30', '35'] } },

  // An M49 region with or without the countries its own label names.
  { m49: '127', kind: 'region', source: 'm49', members: { of: ['34'], except: ['356'] } },
  { m49: '223', kind: 'region', source: 'm49', members: { of: ['30'], except: ['156', '392'] } },
  {
    m49: '485',
    kind: 'region',
    source: 'm49',
    members: { of: ['145'], except: ['31', '51', '196', '268', '376'] },
  },
  { m49: '518', kind: 'region', source: 'm49', members: { of: ['30'], except: ['392'] } },
  { m49: '738', kind: 'region', source: 'm49', members: { of: ['202', '729'] } },
  { m49: '746', kind: 'region', source: 'm49', members: { of: ['15'], except: ['729'] } },

  // The European Union.
  {
    m49: '97',
    kind: 'group',
    source: 'eu',
    members: {
      of: [
        '40', // Austria
        '56', // Belgium
        '100', // Bulgaria
        '191', // Croatia
        '196', // Cyprus
        '203', // Czechia
        '208', // Denmark
        '233', // Estonia
        '246', // Finland
        '250', // France
        '276', // Germany
        '300', // Greece
        '348', // Hungary
        '372', // Ireland
        '380', // Italy
        '428', // Latvia
        '440', // Lithuania
        '442', // Luxembourg
        '470', // Malta
        '528', // Netherlands
        '616', // Poland
        '620', // Portugal
        '642', // Romania
        '703', // Slovakia
        '705', // Slovenia
        '724', // Spain
        '752', // Sweden
      ],
    },
  },

  // Published as aggregates, with no member list.
  { m49: '135', kind: 'region', members: null },
  { m49: '514', kind: 'group', members: null },
  { m49: '515', kind: 'group', members: null },
];
