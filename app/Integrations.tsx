'use client'

import Image from 'next/image'
import { useState } from 'react'
import { FileSignature, Plus, Sparkles } from 'lucide-react'
import s from './landing.module.css'

function logo(file: string, alt: string) {
  return <Image unoptimized src={'/integrations/' + file} alt={alt} width={90} height={48}/>
}

const cards = [
  {
    title: 'Poder Judicial',
    icon: logo('pjud.png', ''),
    text: 'Consulta folios y abre documentos de causas civiles sin salir de Notifica IA, con tu sesión de la Oficina Judicial Virtual activa en Chrome. Hoy el retiro y la devolución se hacen en la OJV. Nuestro objetivo es que también puedas gestionarlos aquí.',
  },
  {
    title: 'Correos',
    icon: <>{logo('gmail.svg', 'Gmail')}{logo('outlook.png', 'Outlook')}</>,
    planned: true,
    text: 'Conecta el correo de tu oficina para que un asistente de IA te ayude a identificar nuevos encargos, relacionar mensajes con sus causas y destacar lo que necesita tu atención.',
  },
  {
    title: 'Boletas',
    icon: logo('sii.jpg', 'SII'),
    planned: true,
    text: 'La integración prevista con el SII te permitirá emitir boletas de honorarios desde Notifica IA y automatizar su emisión y envío para determinadas diligencias. Hoy puedes preparar recibos aquí y emitir la boleta en el SII.',
  },
  {
    title: 'Firma electrónica avanzada',
    icon: <FileSignature/>,
    text: 'Revisa y firma tus estampos con Firmar Digital. Tú autorizas cada firma y mantienes el control de tu token y tu contraseña. Para firmar a distancia, tu equipo de firma debe estar configurado y conectado.',
  },
  {
    title: 'Medios de pago',
    icon: logo('mp.svg', 'Mercado Pago'),
    planned: true,
    text: 'Queremos que los abogados puedan pagarte por Webpay desde el mismo encargo y que tu oficina pueda identificar a qué causa corresponde cada pago.',
  },
  {
    title: 'Mapas',
    icon: logo('maps.svg', 'Google Maps'),
    text: 'Selecciona las diligencias del día y revisa sus domicilios en el mapa. Notifica IA propone un orden de visitas para reducir los traslados y aprovechar mejor cada salida a terreno.',
  },
  {
    title: 'Y más',
    icon: <Sparkles/>,
    text: 'Personaliza tus plantillas de estampos, recupera documentos firmados y revisa los cobros pendientes. Tu equipo puede seguir cada encargo sin reconstruir su historia entre correos y planillas.',
  },
]

export default function Integrations() {
  const [active, setActive] = useState<number | null>(null)
  const [pinned, pin] = useState<number | null>(null)
  function close() {
    setActive(null)
    pin(null)
  }

  return <section className={s.integrations} aria-labelledby="integraciones">
    <div className={s.wrap}>
      <h2 id="integraciones">Integrado con todo lo que ocupas y más.</h2>
      <div className={s.tiles}
        onPointerLeave={() => setActive(pinned)}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close() }}
        onKeyDown={event => { if (event.key === 'Escape') close() }}>
        {cards.map((card, i) => {
          const open = active === i
          return <div className={s.tile} key={card.title}>
            <button type="button" aria-expanded={open} aria-controls={'integration-' + i}
              onPointerEnter={event => { if (event.pointerType === 'mouse') setActive(i) }}
              onClick={() => {
                if (pinned === i && open) close()
                else { pin(i); setActive(i) }
              }}>
              <span className={s.mark}>{card.icon}</span>
              <span>{card.title}</span>
              {card.planned && <small>En proyecto</small>}
              <Plus size={16} aria-hidden="true"/>
            </button>
            <div id={'integration-' + i} className={s.description} hidden={!open}>
              <strong>{card.title}{card.planned ? ' · En proyecto' : ''}</strong>
              <p>{card.text}</p>
            </div>
          </div>
        })}
      </div>
    </div>
  </section>
}
