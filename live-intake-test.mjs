import {chromium} from 'playwright';
import {expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';

const baseURL = process.env.SENTINEL_TEST_URL;
if (!baseURL) throw new Error('Set SENTINEL_TEST_URL to a server using an empty test database.');

const browser = await chromium.launch();
const check = expect.configure({timeout:20000});
try {
  const operator = await browser.newPage({baseURL, viewport:{width:390,height:844}});
  const observer = await browser.newPage({baseURL});
  await Promise.all([operator.goto('/'),observer.goto('/')]);
  await check(observer.getByText('No open calls.')).toBeVisible();

  await operator.getByRole('button',{name:'Live intake'}).click();
  await operator.getByRole('button',{name:'Play Kannada call'}).click();
  const assessment = operator.getByRole('complementary',{name:'Live assessment'});
  await check(assessment.getByText('Priority review',{exact:true})).toBeVisible();
  await check(assessment.getByText('Immediate',{exact:true})).toBeVisible();
  await check(assessment.getByText('Confirm the exact location.')).toBeVisible();
  await check(operator.getByText('Connection dropped',{exact:true})).toBeVisible();
  await check(operator.getByLabel('Review English captions')).toHaveValue(/unconscious/i);
  await check(assessment.getByText(/attempt a callback/)).toBeVisible();
  await check(operator.getByText('Audio playback is unavailable.',{exact:false})).toHaveCount(0);
  expect(await operator.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);

  // A reload must keep the unsaved dropped-call draft in the originating tab.
  await operator.reload();
  await operator.getByRole('button',{name:'Live intake'}).click();
  await check(operator.getByLabel('Review English captions')).toHaveValue(/unconscious/i);
  await operator.getByRole('button',{name:'Save to queue'}).click();
  await check(observer.getByRole('button',{name:/Kannada road accident \(live replay\).*Immediate/})).toBeVisible();
  await check(operator.getByRole('region',{name:'Selected call'}).getByText(/connection dropped before verification/)).toBeVisible();
  await operator.getByLabel('Operator note').fill('Confirm exact location on callback');
  await operator.getByRole('button',{name:'Request callback'}).click();
  await observer.getByRole('button',{name:'Audit log'}).click();
  await check(observer.getByText('Confirm exact location on callback')).toBeVisible();

  const retry = {intakeId:randomUUID(),title:'Retry check',text:'',language:'English'};
  const requests = await Promise.all([1,2].map(()=>observer.request.post('/api/calls',{data:retry})));
  expect(requests.map(item=>item.status())).toEqual([201,201]);
  const answers = await Promise.all(requests.map(item=>item.json()));
  expect(answers[0].id).toBe(answers[1].id);
  const state=await (await observer.request.get('/api/calls')).json();
  expect(state.calls).toHaveLength(2);
  console.log('Replay escalated, disconnect draft survived reload, audit synced, and retry created one call.');
} finally {
  await browser.close();
}
