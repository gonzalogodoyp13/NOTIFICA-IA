'use client'

import { useState } from 'react'
import s from './landing.module.css'

const stages = [
  ['Causa', 'Empieza con los antecedentes a mano', 'Busca por rol y reúne los documentos de la causa. Con la extensión de Chrome y tu sesión de la Oficina Judicial Virtual puedes consultar folios civiles y abrir sus PDF.', 'C-1248-2026', 'Juicio ejecutivo', 'Folios y documentos'],
  ['Ruta', 'Haz que cada salida rinda más', 'Elige las diligencias de hoy, revisa sus domicilios y arma el recorrido en el mapa. Agrupar visitas cercanas te ayuda a evitar viajes de ida y vuelta y a gastar menos en combustible.', 'Ruta del día', 'Santiago · Providencia · Ñuñoa', '3 visitas programadas'],
  ['Estampo', 'Deja constancia sin partir de cero', 'Elige la plantilla que corresponde al resultado de la diligencia. Reutiliza los antecedentes de la causa y revisa el texto antes de preparar el documento para firma.', 'Estampo de notificación', 'Rol C-1248-2026', 'Listo para revisar'],
  ['Firma', 'Tú decides qué se firma', 'Revisa el documento, firma electrónicamente con tu certificado mediante Firmar Digital y encuentra el respaldo en Firmados cuando lo necesites.', 'Estampo firmado', 'C-1248-2026.pdf', 'Firma electrónica'],
  ['Cobranza', 'Que ninguna gestión quede sin cobrar', 'Consulta los montos de tus diligencias, prepara recibos y revisa qué queda por cobrar. Ten los antecedentes a mano cuando corresponda emitir la boleta en el SII.', 'Cobranza', 'Honorarios de la diligencia', 'Pago pendiente'],
]

export default function Journey() {
  const [index, select] = useState(0)
  const [,title,body,name,detail,status] = stages[index]
  const [values, change] = useState(['12','5','20','8000'])
  const [jobs,minutes,days,cost] = values.map(Number)
  const hours = jobs * minutes * days / 60
  const format = new Intl.NumberFormat('es-CL',{maximumFractionDigits:1})
  return <>
    <section id="funciones" className={s.wrap}>
      <span className={s.label}>Así funciona Notifica IA</span>
      <h2> Sigue una causa de principio a fin</h2>
      <div className={s.steps}>{stages.map(([label],i)=>
        <button key={label} aria-pressed={i===index} onClick={()=>select(i)}>{i+1}. {label}</button>
      )}</div>
      <div className={s.story} aria-live="polite">
        <div><h3>{title}</h3><p>{body}</p></div>
        <div className={s.sample}><small>Ejemplo de diligencia</small><strong>{name}</strong><p>{detail}</p><b>{status}</b></div>
      </div>
    </section>
    <section className={s.savings} id="ahorro"><div className={s.wrap}>
      <div><h2>¿Cuánto vale el tiempo que podrías recuperar?</h2>
        <p>Piensa en los minutos que dedicas a copiar datos, buscar archivos y preparar documentos. Ajusta este ejemplo a tu oficina.</p>
        <output aria-live="polite">{format.format(hours)} horas al mes</output>
        <strong>Equivalen a $ {format.format(Math.round(hours*cost))} CLP de tiempo de trabajo.</strong>
        <p><small>Estimación según tus supuestos. El valor del tiempo liberado no garantiza una reducción de gastos ni incluye el costo del software.</small></p>
      </div>
      <div className={s.inputs}>{['Diligencias por día','Minutos que ahorrarías por diligencia','Días de trabajo al mes','Costo por hora en pesos'].map((label,i)=>
        <label key={label}>{label}<input type="number" min="0" max={i===2?31:undefined} value={values[i]} onChange={e=>{
          const value=e.target.value
          if (+value>=0 && +value<1e9 && (i!==2 || +value<=31)) change(values.map((v,j)=>i===j?value:v))
        }}/></label>
      )}</div>
    </div></section>
  </>
}
