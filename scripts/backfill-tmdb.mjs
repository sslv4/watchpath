import {writeFileSync} from 'node:fs'
import {bundledFiles} from '../src/catalog-store.mjs'
import {validateCatalog} from '../src/validate-catalog.mjs'
import {parseFiles} from './catalog-policy.mjs'
import {fillTmdbIds} from './tmdb-ids.mjs'

// node scripts/backfill-tmdb.mjs [--write]
// Dry run by default. With --write, only data/catalog.json changes. Run
// node publish-catalog.mjs --write afterwards to refresh the manifest.
const files=bundledFiles()
const original=parseFiles(files)
validateCatalog(original)
const data=structuredClone(original)
const report=await fillTmdbIds(data.catalog)
const safe=s=>String(s).replace(/[\p{C}\r\n]+/gu,' ').slice(0,300)
for(const [field,label] of [['changes','Filled'],['conflicts','Conflicts (left unchanged)'],['unresolved','Unresolved'],['errors','Unavailable']]){
  if(!report[field].length)continue
  console.log('\n'+label+' ('+report[field].length+')')
  for(const line of report[field])console.log('  '+safe(line))
}
validateCatalog(data,original)
const text=JSON.stringify(data.catalog,null,2)+'\n'
if(process.argv.includes('--write')&&text!==files.catalog){
  writeFileSync('data/catalog.json',text)
  console.log('\nWrote data/catalog.json. Run node publish-catalog.mjs --write next.')
}else{
  console.log('\n'+(text===files.catalog?'No changes.':'Dry run. The catalog is unchanged.'))
}
if(report.errors.length)process.exitCode=1
