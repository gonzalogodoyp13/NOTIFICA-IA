import { expect, it } from 'vitest'
import { createDemo } from '@/lib/ojv/pilot-demo'
import { firstPageHandle, pilotRequest, pilotResult, selectedActions } from '@/lib/ojv/pilot'
import { browserAction } from '@/lib/ojv/browser-protocol'

const filters={court:'91',tribunal:'364'}
const rit={letter:'C',number:'77',year:'2099'}
const search={op:'returns',...filters,status:'Pendientes',query:rit} as const

it('resets a paged date list before a shorter RIT lookup using the fresh handle from Volver',async()=>{
  const read=createDemo()
  const first=await read({...search,query:{from:'2099-11-19',to:'2099-11-19'}})
  if(first.kind!=='list') throw Error()
  expect(firstPageHandle(first)).toBeUndefined()
  const second=await read({op:'page',id:first.pages[0].id})
  if(second.kind!=='list') throw Error()
  const detail=await read({op:'detail',id:second.rows[0].id})
  if(detail.kind!=='detail') throw Error()
  const restored=await read({op:'back',id:detail.back})
  if(restored.kind!=='list') throw Error()
  expect(restored.page).toBe('2')
  expect(await read({op:'page',id:firstPageHandle(restored)!})).toMatchObject({page:'1'})
  expect(firstPageHandle({...restored,pages:[{label:'Primera',id:'fresh'}]})).toBe('fresh')
})

it('accepts exactly one search mode and ordered calendar dates, with no arbitrary span',()=>{
  for(const query of [rit,{from:'2000-01-01',to:'2099-12-31'}])
    expect(pilotRequest.safeParse({...search,query}).success).toBe(true)
  for(const query of [{...rit,from:'2026-01-01'},{from:'2026-02-30',to:'2026-03-01'},{from:'2026-02-02',to:'2026-02-01'}])
    expect(pilotRequest.safeParse({...search,query}).success).toBe(false)
})

it('rejects arbitrary controls, portal tokens, writes and unsupported protocol versions',()=>{
  const envelope={action:'pilot',protocol:2,request:search}
  expect(browserAction.safeParse(envelope).success).toBe(true)
  expect(browserAction.safeParse({...envelope,protocol:1}).success).toBe(false)
  for(const request of [{op:'detail',id:'raw.token'},{...search,selector:'#retirar'},...['upload','save','close','delete','submit'].map(op=>({op}))])
    expect(browserAction.safeParse({...envelope,request}).success).toBe(false)
})

it('reviews only assigned parties, preserves repeated warnings and clears stale choices on book change',async()=>{
  const read=createDemo()
  const data=pilotResult.parse(await read({op:'lookup',...filters,rit}))
  if(data.kind!=='case') throw Error()
  expect(data.history).toHaveLength(2)
  expect(selectedActions(data,{})).toEqual([])
  const choices=Object.fromEntries(data.parties.slice(0,2).map((p,i)=>[p.id,p.choices[i].id]))
  expect(selectedActions(data,choices).map(x=>x.action)).toEqual(['Notificación de demanda','Embargo'])
  const next=pilotResult.parse(await read({op:'book',id:data.books[1].id}))
  if(next.kind!=='case') throw Error()
  expect(selectedActions(next,choices)).toEqual([])
})

it('separates identical rows, multiple mobile events, empty evidence, unavailable evidence and completed fields',async()=>{
  const read=createDemo()
  const list=pilotResult.parse(await read(search))
  if(list.kind!=='list') throw Error()
  const [a,b]=list.rows
  expect(a.id).not.toBe(b.id)
  expect({...a,id:b.id}).toEqual(b)
  const events=pilotResult.parse(await read({op:'mobile',id:a.id}))
  if(events.kind!=='events') throw Error()
  expect(events.events.map(x=>x.created)).toEqual(['02/12/2099 12:06:16','02/12/2099 15:30:28'])
  expect(await read({op:'mobile',id:b.id})).toEqual({kind:'events',events:[]})
  const detail=pilotResult.parse(await read({op:'detail',id:b.id}))
  if(detail.kind!=='detail') throw Error()
  expect(detail.rows).toHaveLength(2)
  expect(detail.record.id).toBe(b.id)
  expect(await read({op:'back',id:detail.back})).toEqual(list)
  const next=await read({op:'page',id:list.pages[0].id})
  if(next.kind!=='list') throw Error()
  await expect(read({op:'mobile',id:next.rows[0].id})).rejects.toThrow()
  await read({...search,status:'Realizadas'})
  const completed=await read({op:'detail',id:a.id})
  if(completed.kind!=='detail') throw Error()
  expect(completed.rows[0].outcomes).toEqual([])
  expect(await read({...search,query:{from:'2098-01-01',to:'2098-01-02'}})).toMatchObject({rows:[]})
})
