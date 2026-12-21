import {build,preview} from 'vite'
import vue from '@vitejs/plugin-vue'
import {chromium} from '@playwright/test'
import {readFileSync as read, writeFileSync as write} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const src='src/components/MenuEnvelope.vue'
const thread=read('src/components/ThreadEnvelope.vue','utf8')
const opts={configFile:false,plugins:[vue()],logLevel:'error'}
const data=`data(){return {envelope:{flags:{seen:true}},hasMultipleRecipients:false,hasWriteAcl:true,hasSeenAcl:true,hasArchiveAcl:true,showArchiveButton:true,hasDeleteAcl:true,moreActionsOpen:false,localMoreActionsOpen:false,snoozeActionsOpen:false,withShowSource:true,debug:true,exportMessageLink:'#download',threadingFile:'#debug',reminderOptions:[],recomputeMenuSize:0}}`
function imports(s){return s.split('\n').filter(l=>l.startsWith('import ')&&(/vue-material-design-icons|@nextcloud\/vue\/components\/NcAction/.test(l))).join('\n')}
function comps(s){return imports(s).split('\n').map(l=>l.split(' ')[1]).join(',')}
const slot=thread.split('@openMailFilterFromEnvelope=')[1].split('<NcActionButton').slice(1).join('<NcActionButton').split('</MenuEnvelope>')[0]
const computed=thread.slice(thread.indexOf('inlineMenuSize() {'),thread.indexOf('account() {',thread.indexOf('inlineMenuSize() {')))
write('Fixture.vue',`<template><div ref="envelope" style="width:calc(100vw - 650px)"><MenuEnvelope v-model:moreActionsOpen="moreActionsOpen" :inline="inlineMenuSize"><NcActionButton${slot}</MenuEnvelope></div></template>
<script>
${imports(thread)}
import MenuEnvelope from './Menu.vue'
export default {components:{MenuEnvelope,${comps(thread)}},${data},computed:{${computed}}}
</script>`)
write('index.html',`<html lang="en"><head data-requesttoken="test"><script>window.OC={config:{},getLanguage:()=>'en',getLocale:()=>'en',getCurrentUser:()=>({uid:'test'})};window._oc_webroot='';window._oc_config={};window._oc_capabilities={};window.t=(a,b)=>b</script></head><body><div id="body-user"><div id="app"></div></div><script type="module" src="/entry.js"></script></body></html>`)
write('entry.js',`import {createApp} from 'vue';import Fixture from './Fixture.vue';const app=createApp(Fixture);app.config.globalProperties.t=window.t;window.vm=app.mount('#app')`)
for(const phase of ['before','after']){
 const s=phase==='before'?execFileSync('git',['show','01da74232e456971ea4bdb6804183aa0476b474d:'+src],{encoding:'utf8'}):read(src,'utf8')
 write('Menu.vue',s.split('<script>')[0]+`<script>
${imports(s)}
 export default {props:['inline'],components:{${comps(s)}},${data},watch:{localMoreActionsOpen(value){this.$emit('update:moreActionsOpen',value)}}}
 </script>`)
 await build({...opts,build:{outDir:'check-dist'}})
 const server=await preview({...opts,build:{outDir:'check-dist'},preview:{host:'127.0.0.1'}})
 const browser=await chromium.launch()
 let reproduced=0
 for(const width of [1024,1280,1920]){
  const page=await browser.newPage({viewport:{width,height:950}})
  page.on('pageerror',e=>console.log('page error',e.message))
  page.setDefaultTimeout(6000)
  await page.goto(server.resolvedUrls.local[0])
  try{
   await page.waitForFunction(()=>window.vm?.$refs.envelope)
   const inline=await page.evaluate(async()=>{window.vm.recomputeMenuSize++;await window.vm.$nextTick();return window.vm.inlineMenuSize})
   console.log(phase,width,inline)
   assert.equal(inline,({1024:0,1280:2,1920:5})[width])
   await page.locator('button[aria-haspopup],.action-item__menutoggle').first().click()
   await page.getByText('Copy direct link',{exact:true}).filter({visible:true}).first().waitFor()
   await page.getByText('More actions',{exact:true}).filter({visible:true}).first().click()
   await page.getByText('Edit as new message',{exact:true}).filter({visible:true}).first().waitFor()
   await page.waitForTimeout(450)
   const text=(await page.locator('[role=menuitem]').allInnerTexts()).join('|')
   const count=(text.match(/View source/g)||[]).length
   const stale=text.includes('Only for message recipients')
   console.log('RESULT',phase,width,'View source',count,'stale',stale,JSON.stringify(text))
   if(stale||count>1)reproduced++
   if(phase==='after'){assert.equal(count,1);assert.equal(stale,false);assert.ok(text.includes('Forward message as attachment'));assert.equal(text.split('|').includes('Reply'),width===1024);assert.equal(text,(width===1024?'Reply|':'')+'More actions|Forward message as attachment|Edit as new message|Reply with meeting|View source|Print message|Download message|Save message to Files|Download thread data for debugging')}
  }catch(e){console.log((await page.locator('body').innerHTML()).slice(-1700));throw e}
  await page.close()
 }
 await browser.close()
 await server.httpServer.close()
 if(phase==='before')assert.equal(reproduced,3)
}
process.exit(0)