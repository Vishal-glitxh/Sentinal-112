import {chromium} from 'playwright';
import {expect} from '@playwright/test';

const url = process.env.SENTINEL_TEST_URL;
if (!url) throw new Error('Set SENTINEL_TEST_URL to a server using an empty test database.');

const browser = await chromium.launch();
const check = expect.configure({timeout:20000});
try {
  const a = await browser.newPage();
  const b = await browser.newPage();
  await Promise.all([a.goto(url), b.goto(url)]);
  for (const page of [a, b]) await check(page.getByText('No open calls.')).toBeVisible();
  await a.getByRole('button',{name:'Run scenario'}).click();
  const row = b.getByRole('button',{name:/#11208.*Road accident/});
  await check(row).toBeVisible();
  await b.getByLabel('Operator note').fill('Shared audit verification');
  await b.getByRole('button',{name:'Complete review'}).click();
  await check(row).toHaveCount(0);
  await a.getByRole('button',{name:'Audit log'}).click();
  await check(a.getByText('Shared audit verification')).toBeVisible();
  await a.reload();
  await a.getByRole('button',{name:'Audit log'}).click();
  await check(a.getByText('Shared audit verification')).toBeVisible();
  const invalid = await a.request.post(new URL('/api/calls/11208/actions',url).href,{data:{type:'Callback requested'}});
  expect(invalid.status()).toBe(409);
  const state = await (await a.request.get(new URL('/api/calls',url).href)).json();
  expect(state.revision).toBe(2);
  expect(state.calls[0].actions).toHaveLength(1);
  console.log('Two browsers synchronised, audit survived reload, and completed-call guard passed.');
} finally {
  await browser.close();
}
