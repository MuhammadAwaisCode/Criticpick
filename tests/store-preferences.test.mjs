import test from 'node:test';
import assert from 'node:assert/strict';
import {storePreferences} from '../src/services/vendor/store-preferences.mjs';
const base={primaryColor:'#ABCDEF',accentColor:'#f97316',storeTheme:'Light',cardStyle:'Standard',defaultLanguage:'English',timezone:'Asia/Karachi',whatsappNumber:'',businessHours:'',physicalAddress:''};
test('normalizes color and support values',()=>assert.equal(storePreferences({...base,whatsappNumber:' +923001234567 '}).primaryColor,'#abcdef'));
for(const [name,change] of [['bad color',{primaryColor:'red'}],['bad theme',{storeTheme:'Other'}],['bad style',{cardStyle:'Other'}],['bad language',{defaultLanguage:'Other'}],['bad timezone',{timezone:'Invalid'}],['bad phone',{whatsappNumber:'03001234567'}],['oversized hours',{businessHours:'x'.repeat(201)}],['control characters',{physicalAddress:'bad\x00'}],['extra field',{vendor_id:'other'}]]) test(name,()=>assert.throws(()=>storePreferences({...base,...change})));
test('missing key',()=>{const {timezone,...rest}=base; assert.throws(()=>storePreferences(rest));});
