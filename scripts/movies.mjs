import {setTimeout as delay} from 'node:timers/promises'

// https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual
// Two bounded queries keep broad franchise joins off the public query server.
// Series membership is discovery evidence only. A shared world can include
// several continuities and never establishes a story date on its own.
const endpoint='https://query.wikidata.org/sparql'
const imdb=id=>/^tt\d{7,10}$/.test(id)
const entity=field=>field?.value?.match(/^https?:\/\/www\.wikidata\.org\/entity\/(Q[1-9]\d*)$/)?.[1]
const label=s=>typeof s==='string'?s.replace(/[\p{C}\s]+/gu,' ').replace(/[<>`~]/g,'').trim().slice(0,160):''

export async function query(fetcher,sparql,pause){
  try{return await request(fetcher,sparql)}
  catch(e){
    // A throttled client must wait for the service's retry window. Leave
    // such responses to the next scan instead of retrying now.
    if(!['TimeoutError','AbortError','TypeError'].includes(e?.name)&&!e?.transient)throw e
    await pause(1500)
    return request(fetcher,sparql)
  }
}

async function request(fetcher,sparql){
  const res=await fetcher(endpoint,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{'User-Agent':'Watchpath catalog (+https://github.com/Sietsevdm/watchpath)',Accept:'application/sparql-results+json'},
    body:new URLSearchParams({query:sparql,format:'json'})
  })
  if(!res.ok){
    const error=Error('HTTP '+res.status)
    error.transient=[502,503,504].includes(res.status)&&!res.headers?.has('retry-after')
    throw error
  }
  const chunks=[]
  let size=0
  for await(const part of res.body){
    size+=part.length
    if(size>4*1024*1024)throw Error('result too large')
    chunks.push(part)
  }
  const rows=JSON.parse(Buffer.concat(chunks).toString('utf8')).results?.bindings
  if(!Array.isArray(rows))throw Error('invalid results')
  return rows
}

function add(index,key,value){
  if(!index.has(key))index.set(key,new Set())
  index.get(key).add(value)
}

export async function scanMovies({catalog},{fetcher=fetch,now=new Date(),pause=delay}={}){
  const report={changes:[],review:[],errors:[]}
  const known=new Map(),groups=new Map(),candidates=new Map()
  for(const p of catalog){
    for(const node of p.nodes){
      for(const id of [node.imdb,node.alternate?.imdb])if(imdb(id))add(known,id,p.id)
    }
  }
  if(!known.size)return report
  const today=now.toISOString().slice(0,10)
  const year=now.getUTCFullYear()
  try{
    // Match IMDb identifiers to Wikidata series (P179) and media franchises
    // (P8345), including TV shows that may have their first spin-off film.
    const seeds=[...known.keys()].map(id=>JSON.stringify(id)).join(' ')
    const series=await query(fetcher,`SELECT DISTINCT ?known ?collection WHERE {
  hint:Query hint:optimizer "None" .
  VALUES ?known { ${seeds} }
  ?seed wdt:P345 ?known ; (wdt:P179|wdt:P8345) ?collection .
}`,pause)
    for(const row of series){
      const group=entity(row.collection)
      if(!group)continue
      for(const pack of known.get(row.known?.value)||[]){
        // Peacemaker bridges the DCEU and its reboot. Keep the two separate.
        if(pack==='dceu'&&group==='Q116545465')continue
        if(!groups.has(group))groups.set(group,new Map())
        add(groups.get(group),pack,row.known.value)
      }
    }
    if(!groups.size)return report
    // Require English as an original language, a film type and a release
    // within the current or two prior calendar years. Exclude reissues.
    const collections=[...groups.keys()].map(id=>'wd:'+id).join(' ')
    const films=await query(fetcher,`SELECT DISTINCT ?collection ?movie ?imdb ?title ?date ?precision ?description ?groupName WHERE {
  hint:Query hint:optimizer "None" .
  VALUES ?collection { ${collections} }
  ?movie (wdt:P179|wdt:P8345) ?collection ; wdt:P345 ?imdb ; wdt:P364 wd:Q1860 ; wdt:P31 ?type .
  FILTER(?type IN (wd:Q11424,wd:Q506240,wd:Q24869))
  ?movie p:P577 ?release .
  ?release a wikibase:BestRank ; psv:P577 ?published .
  ?published wikibase:timeValue ?date ; wikibase:timePrecision ?precision .
  FILTER(YEAR(?date) >= ${year-2} && YEAR(?date)<=${year})
  FILTER NOT EXISTS { ?movie wdt:P577 ?older FILTER(YEAR(?older)<${year-2}) }
  FILTER NOT EXISTS { ?movie (wdt:P31|wdt:P136)/wdt:P279* wd:Q202866 }
  FILTER NOT EXISTS { ?movie (wdt:P31|wdt:P136)/wdt:P279* wd:Q93204 }
  ?movie rdfs:label ?title .
  FILTER(LANG(?title) = "en")
  OPTIONAL { ?movie schema:description ?description FILTER(LANG(?description) = "en") }
  OPTIONAL { ?collection rdfs:label ?groupName FILTER(LANG(?groupName) = "en") }
}`,pause)
    for(const row of films){
      const id=row.imdb?.value, movie=entity(row.movie), group=entity(row.collection)
      const title=label(row.title?.value)
      if(!imdb(id)||known.has(id)||!movie||!groups.has(group)||!title)continue
      // Some animated works are tagged simply "film" in Wikidata.
      if(/\b(?:animat(?:ion|ed)|anime|cartoon|documentary|stop[- ]motion)\b/i.test(row.description?.value))continue
      const day=row.date?.value?.slice(0,10),precision=Number(row.precision?.value)
      if(!/^\d{4}-\d\d-\d\d$/.test(day)||day>today||Number(day.slice(0,4))<year-2||
         ![9,10,11].includes(precision)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)continue
      // Report only the precision supplied by the source, e.g. "2026"
      // instead of inventing a January 1 premiere for year-only records.
      const date=day.slice(0,precision===11?10:precision===10?7:4)
      if(!candidates.has(id))candidates.set(id,{movie,title,date,packs:new Map(),groups:new Set()})
      const match=candidates.get(id)
      if(date.startsWith(match.date)||(!match.date.startsWith(date)&&date<match.date))match.date=date
      for(const [pack,anchors] of groups.get(group)){
        for(const knownId of anchors)add(match.packs,pack,knownId)
      }
      match.groups.add(label(row.groupName?.value)||group)
    }
    for(const [id,m] of [...candidates].sort(([ia,a],[ib,b])=>b.date.localeCompare(a.date)||ia.localeCompare(ib))){
      // A single shared crossover film should not attribute every MCU release
      // to X-Men. Keep the most strongly matched franchise(s), preserving ties.
      const best=Math.max(...[...m.packs.values()].map(ids=>ids.size))
      const packs=[...m.packs].filter(([,ids])=>ids.size===best).map(([pack])=>pack).sort()
      report.review.push(packs.join(', ')+' · '+m.title+' · Listed '+m.date+' · '+id+
        ' · Shared series '+[...m.groups].sort().slice(0,3).join(', ')+
        ' · Check continuity and story placement · https://www.wikidata.org/wiki/'+m.movie+' · https://www.imdb.com/title/'+id+'/')
    }
  }catch(error){
    const reason=/^HTTP \d{3}$|^result too large$|^invalid results$/.test(error?.message)?error.message:'lookup failed'
    report.errors.push('Wikidata film discovery · '+reason+' · '+endpoint)
  }
  return report
}
