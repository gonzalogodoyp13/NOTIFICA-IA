import type { Request, Result } from './pilot'
import { createDevolucionDemo, type DemoReturnRow } from './devolucion-demo'

// Session-local synthetic rows. No bridge, network, or storage access.
export function createDemo(enableDevolucion = false) {
  const id = () => crypto.randomUUID()
  const option = (label:string) => ({id:id(),label})
  const books = ['1 Principal','2 Apremio'].map(option)
  let selected = books[0].id
  let rit = 'C-77-2099'
  let page = 0
  let status = 'Pendientes'
  let matches = true
  const pages = ['1','2'].map(option)
  const court = 'Tribunal de ejemplo'
  const opened = '19-11-2099'
  const caption = 'Ejemplo / Prueba'
  const records = [0,0,1].map(i=>({id:id(),book:books[i].label,court,caption,opened,mobile:true}))
  const devolucion = enableDevolucion ? createDevolucionDemo() : null
  const returnRows: DemoReturnRow[] = [
    { id:'1', party:'DDO. Prueba', action:'Notificación de demanda',
      outcomes:[{ id:'success', label:'Exitosa' }, { id:'unsuccessful', label:'Fallida' }] },
    { id:'2', party:'DTE. Ejemplo', action:'Embargo',
      outcomes:[{ id:'certified', label:'Certificación' }] },
  ]
  if (devolucion) for (const record of records) devolucion.register(record.id, returnRows)
  const list = ():Result => {
    const visible = devolucion && rit === 'C-77-2099'
      ? records.filter(record => devolucion.get(record.id).state === (status === 'Pendientes' ? 'pending' : 'closed'))
      : records
    const pageCount = Math.ceil(visible.length / 2)
    page = Math.max(0, Math.min(page, pageCount - 1))
    return {kind:'list',page:String(page+1),
      pages:matches ? pages.filter((_,i)=>i<pageCount && i!==page) : [],
      rows:matches ? visible.slice(page*2,page*2+2).map(row=>({...row,rit})) : []}
  }
  const caseData = ():Result => ({kind:'case',rit:rit+'-D',ruc:'Ejemplo',court,caption,opened,books,selected,
    warning:'Existe un retiro activo para esta causa.',expand:null,
    history:['19/11/2099 · Receptor de ejemplo · Notificación de demanda','19/11/2099 · Receptor de ejemplo · Notificación de demanda'],
    parties:(selected===books[0].id ? ['DTE. Ejemplo','DDO. Prueba','AB.DTE. Ejemplo'] : ['DDO. Prueba']).map(name=>({
      id:id(),name,choices:['Notificación de demanda','Embargo','Certificación'].map(option),
    }))})
  const read = async (r:Request):Promise<Result> => {
    switch(r.op) {
      case 'catalog': return {kind:'catalog',courts:[{id:'91',label:'Corte de ejemplo'}],tribunals:r.court?[{id:'364',label:court}]:[]}
      case 'lookup': rit=Object.values(r.rit).join('-'); selected=books[0].id; return caseData()
      case 'book': selected=r.id; return caseData()
      case 'returns':
        status=r.status
        page=0
        rit='letter' in r.query ? Object.values(r.query).join('-') : 'C-77-2099'
        matches='letter' in r.query || (r.query.from<='2099-11-19' && r.query.to>='2099-11-19')
        return list()
      case 'page': page=pages.findIndex(p=>p.id===r.id); return list()
      case 'back': return list()
      case 'mobile':
        if (r.id===records[2].id) throw new Error('Información móvil no disponible para este ejemplo.')
        return {kind:'events',events:r.id===records[1].id ? [] : ['12:06:16','15:30:28'].map(time=>({
          cause:rit,ruc:'Ejemplo',opened,created:'02/12/2099 '+time,
        }))}
      case 'detail': {
        const record=records.find(x=>x.id===r.id)
        if (!record) throw new Error('Vuelve a consultar.')
        if (devolucion && rit === 'C-77-2099') {
          const work = devolucion.get(record.id)
          return {kind:'detail',back:id(),record:{...record,rit},rows:work.rows.map((row,i)=>({
            party:row.party,action:row.action,diligence:'02-12-2099 15:30:28',
            outcomes:work.state==='pending'?row.outcomes:[],
            current:row.outcomes.find(option=>option.id===row.outcome)?.label || '',
            attachment:row.attachment?.name || '',mobile:!i,document:true,
          }))}
        }
        const pending=status==='Pendientes'
        return {kind:'detail',back:id(),record:{...record,rit},rows:['DDO. Prueba','DTE. Ejemplo'].map((party,i)=>({
          party,action:i?'Embargo':'Notificación de demanda',diligence:'02-12-2099 15:30:28',
          outcomes:pending?(i?['Certificación']:['Certificación','Exitosa']).map(option):[],
          current:pending?'Certificación':'',attachment:pending && i?'ejemplo.pdf':'',mobile:!i,document:true,
        }))}
      }
      default: throw new Error('Consulta no disponible.')
    }
  }
  return Object.assign(read, { devolucion })
}
