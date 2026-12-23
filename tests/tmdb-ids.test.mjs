import assert from 'node:assert/strict'
import {fillTmdbIds} from '../scripts/tmdb-ids.mjs'

const catalog=[{id:'a',nodes:[
  {key:'film',imdb:'tt1000001',type:'movie'},
  {key:'known',tmdb:5,imdb:'tt1000002',type:'movie'},
  {key:'show-1',imdb:'tt1000003',tvdb:9,type:'tv',seasons:[1],alternate:{imdb:'tt1000004',tvdb:8,seasons:[0]}},
  {key:'show-2',imdb:'tt1000003',type:'tv',seasons:[2]},
  {key:'twice',imdb:'tt1000005',type:'movie'},
  {key:'wrong-type',imdb:'tt1000006',type:'tv'},
  {key:'none',imdb:'tt1000007',type:'movie'},
  {key:'clash',tmdb:7,imdb:'tt1000008',type:'movie'}
]}]
const before=structuredClone(catalog)
const row=(id,fields)=>Object.fromEntries([['id',{value:id}],...Object.entries(fields).map(([k,v])=>[k,{value:v}])])
const rows=[
  row('tt1000001',{movie:'101'}),row('tt1000002',{movie:'5'}),
  row('tt1000003',{tv:'303'}),row('tt1000004',{tv:'404'}),
  row('tt1000005',{movie:'501'}),row('tt1000005',{movie:'502'}),
  row('tt1000006',{movie:'606'}),
  row('tt1000008',{movie:'808'}),
  row('tt1000001',{movie:'not-a-number'}),row('tt9999999',{movie:'1'}),row('bad',{movie:'1'})
]
let calls=0
const report=await fillTmdbIds(catalog,{pause:async()=>{},fetcher:async(url,request)=>{
  calls++
  assert.equal(url,'https://query.wikidata.org/sparql')
  assert.equal(request.method,'POST')
  const q=request.body.get('query')
  assert.ok(q.includes('wdt:P345')&&q.includes('wdt:P4947')&&q.includes('wdt:P4983'))
  assert.ok(q.includes('"tt1000001"')&&q.includes('"tt1000004"'))
  return Response.json({results:{bindings:rows}})
}})
const nodes=Object.fromEntries(catalog[0].nodes.map(n=>[n.key,n]))
assert.equal(calls,1)
assert.equal(nodes.film.tmdb,101)
assert.deepEqual(Object.keys(nodes.film),['key','tmdb','imdb','type'])
assert.equal(nodes.known.tmdb,5)
assert.equal(nodes['show-1'].tmdb,303)
assert.equal(nodes['show-2'].tmdb,303)
assert.deepEqual(Object.keys(nodes['show-1']),['key','tmdb','imdb','tvdb','type','seasons','alternate'])
assert.deepEqual(Object.keys(nodes['show-1'].alternate),['imdb','tvdb','tmdb','seasons'])
assert.equal(nodes['show-1'].alternate.tmdb,404)
// Ambiguous, wrong-type and absent IDs stay empty, and conflicts keep the catalog value.
assert.equal('tmdb' in nodes.twice,false)
assert.equal('tmdb' in nodes['wrong-type'],false)
assert.equal('tmdb' in nodes.none,false)
assert.equal(nodes.clash.tmdb,7)
assert.equal(report.changes.length,4)
assert.equal(report.unresolved.length,3)
assert.ok(report.unresolved.some(s=>s.startsWith('twice')&&s.includes('ambiguous')))
assert.deepEqual(report.conflicts,['clash (tt1000008) · catalog 7 · Wikidata 808'])
assert.deepEqual(report.errors,[])

// A failed lookup leaves its entries unchanged and is reported.
const again=structuredClone(before)
const failed=await fillTmdbIds(again,{pause:async()=>{},fetcher:async()=>new Response('',{status:500})})
assert.deepEqual(again,before)
assert.equal(failed.errors.length,1)
assert.equal(failed.unresolved.length,0)

// Large catalogs are queried in bounded batches.
const big=[{id:'b',nodes:Array.from({length:170},(_,i)=>({key:'k'+i,imdb:'tt'+String(2000000+i),type:'movie'}))}]
let batches=0
await fillTmdbIds(big,{pause:async()=>{},fetcher:async(url,request)=>{
  batches++
  assert.ok((request.body.get('query').match(/"tt\d+"/g)??[]).length<=80)
  return Response.json({results:{bindings:[]}})
}})
assert.equal(batches,3)
console.log('tmdb id backfill checks passed')
