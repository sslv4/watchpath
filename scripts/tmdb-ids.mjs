import {setTimeout as delay} from 'node:timers/promises'
import {query} from './movies.mjs'

// Fill missing TMDB identifiers from Wikidata, keyed on the IMDb ID every
// entry already carries. P345 is the IMDb ID, P4947 the TMDB movie ID and
// P4983 the TMDB TV series ID. A value is used only when Wikidata names
// exactly one ID of the entry's own type. Existing IDs are never replaced.
const imdb=id=>/^tt\d{7,10}$/.test(id)
const tmdb=id=>/^[1-9]\d{0,9}$/.test(id)
const batch=80

function targets(catalog){
  const list=[]
  for(const pack of catalog){
    for(const node of pack.nodes){
      list.push({node,holder:node,anchor:'key'})
      const alt=node.alternate
      if(alt)list.push({node,holder:alt,anchor:'tvdb' in alt?'tvdb':'imdb'})
    }
  }
  return list
}

function place(holder,anchor,value){
  const entries=Object.entries(holder).flatMap(([k,v])=>k===anchor?[[k,v],['tmdb',value]]:[[k,v]])
  for(const k of Object.keys(holder))delete holder[k]
  Object.assign(holder,Object.fromEntries(entries))
}

export async function fillTmdbIds(catalog,{fetcher=fetch,pause=delay}={}){
  const report={changes:[],conflicts:[],unresolved:[],errors:[]}
  const list=targets(catalog)
  const ids=[...new Set(list.map(t=>t.holder.imdb).filter(imdb))].sort()
  const index=new Map()
  for(let i=0;i<ids.length;i+=batch){
    if(i)await pause(1500)
    const values=ids.slice(i,i+batch).map(id=>'"'+id+'"').join(' ')
    const sparql='SELECT ?id ?movie ?tv WHERE { VALUES ?id { '+values+' } ?item wdt:P345 ?id . '+
      'OPTIONAL { ?item wdt:P4947 ?movie } OPTIONAL { ?item wdt:P4983 ?tv } }'
    try{
      for(const row of await query(fetcher,sparql,pause)){
        const id=row.id?.value
        if(!imdb(id))continue
        const found=index.get(id)??{movie:new Set(),tv:new Set()}
        if(tmdb(row.movie?.value))found.movie.add(row.movie.value)
        if(tmdb(row.tv?.value))found.tv.add(row.tv.value)
        index.set(id,found)
      }
    }catch(e){
      report.errors.push('Wikidata lookup failed for '+ids.slice(i,i+batch).length+' IDs starting at '+ids[i]+' · '+e.message)
      for(const id of ids.slice(i,i+batch))index.set(id,null)
    }
  }
  for(const {node,holder,anchor} of list){
    const found=index.get(holder.imdb)
    const label=node.key+' ('+holder.imdb+')'
    if(found===null)continue
    const values=[...(found?.[node.type]??[])]
    if(holder.tmdb!==undefined){
      if(values.length&&!values.includes(String(holder.tmdb)))report.conflicts.push(label+' · catalog '+holder.tmdb+' · Wikidata '+values.join(', '))
    }else if(values.length===1){
      place(holder,anchor,Number(values[0]))
      report.changes.push(label+' · '+node.type+' '+values[0])
    }else{
      report.unresolved.push(label+' · '+(values.length?'ambiguous: '+values.join(', '):'no Wikidata ID'))
    }
  }
  return report
}
