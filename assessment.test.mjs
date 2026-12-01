import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assess,relatedCalls} from './assessment.mjs';

const scenarios = JSON.parse(readFileSync(new URL('./scenarios.json',import.meta.url)));
for (const scenario of scenarios) {
  test(scenario.title, () => {
    const result = assess(scenario.translation || scenario.text,scenario.dropped);
    assert.equal(result.urgency,scenario.expected);
    assert.ok(result.evidence.length);
  });
}
test('A possible misuse cue cannot lower the urgency of the same emergency', () => {
  const origin = assess('A person is unconscious.');
  const combined = assess('This is a prank. A person is unconscious.');
  assert.equal(combined.urgency,origin.urgency);
  assert.equal(combined.misuseCue,'This is a prank');
});
test('A dropped call retains urgent evidence and suggests a callback', () => {
  const result = assess('A person is unconscious.',true);
  assert.equal(result.urgency,'Immediate');
  assert.match(result.followUp,/callback/);
});
test('Related calls require a matching reported location and service', () => {
  const first = {id:'first',assessment:assess(scenarios[0].text)};
  const second = {id:'second',assessment:assess(scenarios[6].text)};
  const third = {id:'third',assessment:assess(scenarios[7].text)};
  assert.deepEqual(relatedCalls(first,[first,second,third]),[second]);
});
