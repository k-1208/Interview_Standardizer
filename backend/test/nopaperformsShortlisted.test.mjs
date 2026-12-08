import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applicationFields, readShortlisted, shortlistedField,
} from '../dist/src/utils/nopaperformsApplication.js';

test('requests the shortlisting field from NoPaperForms', () => {
  assert.equal(shortlistedField, 'field_120818');
  assert.ok(applicationFields.includes(shortlistedField));
});

test('reads shortlisting from the NoPaperForms checkbox value', () => {
  assert.equal(readShortlisted([{ id: '1504624', title: 'Yes' }]), true);
  assert.equal(readShortlisted([{ id: '1504624', title: ' yes ' }]), true);
  assert.equal(readShortlisted([]), false);
  assert.equal(readShortlisted([{ id: '1', title: 'No' }]), false);
  assert.equal(readShortlisted(null), false);
  assert.equal(readShortlisted(undefined), false);
  assert.equal(readShortlisted('Yes'), true);
});
