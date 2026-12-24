/**
 * @fileoverview Finds amounts of dollars per day in a query, which is how most people name the
 * international poverty line: "$2.15 a day". Pure.
 *
 * Module contract:
 * - The figure itself does not count, because the line is revised: $1.90, $2.15, $3.00.
 * - The line exists only in US and international dollars. Another currency is not an amount here, and
 *   neither are millions of dollars a day.
 * - Reads in time linear in the length of the text.
 *
 * @module services/sdg/daily-amount
 */

/** An amount per day, by its position in the text. */
export interface DailyAmount {
  readonly end: number;
  /** Whether it is an upper limit: "less than $2.15 a day", "on $2.15 a day". Without one it can be the price of something. */
  readonly isLimit: boolean;
  /** Where the words before it that make it a limit start. The same as `start` without any. */
  readonly limitStart: number;
  readonly start: number;
}

const NUMBER = String.raw`(?<![\d.,])\d+(?:[.,]\d+){0,3}`;
const COUNT = `(?:${NUMBER}|one|two|three|four|five|six|seven|eight|nine|ten)`;
const WHOSE = String.raw`(?:usd?|u\.s\.?|united states|int(?:'?l|ernational)?\.?|i|ppp)`;
const DOLLARS = String.raw`(?:(?:${WHOSE}\s?)?\$|(?:${WHOSE}\s)?(?:usd|dollars?))`;

/** `US$2.15`, `$2.15 USD`, `2.15 dollars`, `PPP US$2.15`, `dollars`. */
const AMOUNT = String.raw`(?:ppp\s?)?(?:${DOLLARS}\s?${NUMBER}(?:\s?${DOLLARS})?|(?:${COUNT}[\s\p{Pd}]?)?${DOLLARS})`;

/** `(2017 PPP)`, `in 2021 PPP terms`, `at 2021 international prices`. */
const PRICES = String.raw`,?\s?\(?(?:(?:in|at|using)\s)?(?:\d{4}\s)?(?:(?:ppp|purchasing power parity)(?:\s\d{4})?(?:\s(?:terms|prices|dollars))?|international\s(?:prices|dollars))\)?`;

const PER = String.raw`(?:\s?/\s?|,?[\s\p{Pd}](?:a|per|each|every)[\s\p{Pd}])`;
const PERSON = `${PER}(?:person|capita|head|adult)`;
const DAY = String.raw`(?:${PER}day|[\s\p{Pd}](?:daily|everyday))`;
const ASIDE = `(?:${PRICES}|${PERSON})`;

const LIMIT = String.raw`(?:(?:less than|no more than|under|below|on)\s(?:(?:just|only|about|around|a)\s)?|(?:<=?|≤)\s?)`;

/** Dollars of other countries, and sums that nobody lives on. */
const OTHER_MONEY = String.raw`(?:million|billion|trillion|thousand|mn|bn|australian|canadian|fijian|hong kong|jamaican|liberian|namibian|new zealand|singapore|taiwan|zimbabwean|aud|cad|hkd|nzd|sgd)\s(?:${WHOSE}\s)?`;

const DAILY_AMOUNT = new RegExp(
  String.raw`(?<limit>(?<![\p{L}\p{N}])${LIMIT})?(?<![\p{L}\p{N}$]|${OTHER_MONEY})(?<amount>${AMOUNT}(?<less>\sor less)?${ASIDE}{0,3}${DAY}(?![\p{L}\p{N}])${ASIDE}{0,2})(?<orLess>\sor less(?![\p{L}\p{N}]))?`,
  'giu',
);

/** In the order of the text. None overlaps another. */
export function findDailyAmounts(text: string): readonly DailyAmount[] {
  return Array.from(text.matchAll(DAILY_AMOUNT), ({ groups = {}, index }) => {
    const { amount = '', less, limit = '', orLess } = groups;
    const start = index + limit.length;
    return {
      end: start + amount.length,
      isLimit: limit !== '' || less !== undefined || orLess !== undefined,
      limitStart: index,
      start,
    };
  });
}
