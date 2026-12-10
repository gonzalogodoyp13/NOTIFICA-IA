import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowRight, ArrowDown, Landmark, Route, MapPin } from 'lucide-react'
import { getSession } from '@/lib/auth-server'
import { getAbogadoAccount } from '@/lib/auth/abogadoAccount'
import Integrations from './Integrations'
import Journey from './Journey'
import s from './landing.module.css'

export const dynamic = 'force-dynamic'
export const metadata = {
  title: 'Notifica IA | Software para receptores judiciales en Chile',
  description: 'Organiza roles, planifica tu ruta de diligencias y gestiona documentos y recibos desde tu oficina receptora.',
}

const consult = '/crear-cuenta?perfil=receptor'
const questions = [
  ['¿Cómo se conecta con el Poder Judicial?', 'Con la extensión de Chrome y tu sesión iniciada en la Oficina Judicial Virtual, puedes consultar folios y PDF de causas civiles compatibles. Para retirar o devolver una causa, realiza la gestión en la OJV.'],
  ['¿Puedo emitir boletas del SII?', 'En Notifica IA puedes preparar recibos y organizar la cobranza. La emisión de la boleta de honorarios electrónica se realiza en el portal del SII.'],
  ['¿Qué papel tiene la inteligencia artificial?', 'Nuestra visión es usar IA para reducir la digitación y facilitar la revisión de antecedentes. Hoy puedes ahorrar trabajo con plantillas de estampos y planificación de rutas. Tú revisas los documentos y decides qué firmar.'],
  ['¿Cómo empiezo a usar Notifica IA?', 'Selecciona “Quiero conocer el sistema”, completa tus datos y te contactaremos para conversar sobre el trabajo de tu oficina y coordinar el acceso.'],
  ['¿Qué puedo consultar antes de salir a terreno?', 'Puedes revisar los antecedentes del rol, las diligencias pendientes y los domicilios que forman parte de tu ruta del día.'],
  ['¿Puedo encargar diligencias como abogado?', <>Sí. En el <Link href="/crear-cuenta">registro de abogados</Link>, selecciona “Quiero encargar” para crear tu cuenta.</>],
] as const

function RoutePreview() {
  return <figure className={s.preview} aria-label="Ejemplo ilustrativo de una ruta en Santiago">
    <svg viewBox="0 0 540 460" aria-hidden="true" className="w-full">
      <defs>
        <pattern id="blocks" width="118" height="92" patternUnits="userSpaceOnUse" patternTransform="rotate(-18)">
          <rect width="118" height="92" fill="#fafcff"/>
          {[[3,3,43,32],[51,3,59,32],[3,40,70,44],[78,40,32,44]].map(([x,y,width,height])=>
            <rect key={x+y} {...{x,y,width,height}} rx="4" fill="#dce6f3" stroke="#d1deec"/>)}
        </pattern>
      </defs>
      <rect width="540" height="460" fill="url(#blocks)"/>
      <path fill="#b7dfce" d="M0 60L87 32 111 105 0 141ZM390 316l134-44 25 91-130 42ZM243 0h93l-62 58Z"/>
      <path d="M-20 275Q155 244 260 152T560 39" fill="none" stroke="white" strokeWidth="37"/>
      <path d="M-20 275Q155 244 260 152T560 39" fill="none" stroke="#96cdf4" strokeWidth="21"/>
      <path d="M40 460L540 120M170 0L320 460" stroke="white" strokeWidth="13"/>
      <g fill="#546980" fontSize="16" fontWeight="600">
        <text x="57" y="178">Santiago</text><text x="333" y="203">Providencia</text>
        <text x="394" y="390">Ñuñoa</text>
      </g>
      {[13,7].map(w=><path key={w} d="M110 216L215 182 192 111 291 79 325 184 267 224 287 286 430 239 447 291" fill="none" stroke={w===13?'white':'#1659dc'} strokeWidth={w} strokeLinejoin="round"/>)}
      {[[110,216],[291,79],[447,291]].map(([x,y],i)=><g key={x} transform={`translate(${x} ${y})`}>
        <path d="M0 2C-5-6-22-19-22-34a22 22 0 1 1 44 0C22-19 5-6 0 2Z" fill="#154fc6" stroke="white" strokeWidth="3"/>
        <text y="-27" textAnchor="middle" fontSize="20" fontWeight="800" fill="white">{i+1}</text>
      </g>)}
    </svg>
    <figcaption><strong className="flex items-center gap-3"><Route color="#1859ce"/>Ruta del día</strong>
      <small>3 diligencias · Santiago</small>
      <div className="mt-3 flex items-center gap-2 border-t pt-3"><MapPin size={17}/> Próxima visita · Providencia</div>
    </figcaption>
  </figure>
}

export default async function Home() {
  if (await getSession()) redirect('/dashboard')
  if (await getAbogadoAccount()) redirect('/abogados')
  return <div className={s.home}>
    <header><div className={s.wrap}>
      <Link className={s.logo} href="/"><Landmark/>NOTIFICA IA</Link>
      <nav><a href="#funciones">Cómo funciona</a><a href="#ahorro">Calcula tu ahorro</a><a href="#preguntas">Preguntas frecuentes</a><Link href="/crear-cuenta">Soy abogado</Link></nav>
      <Link href="/login">Iniciar sesión <ArrowRight size={17}/></Link>
    </div></header>
    <section className={s.hero}><div className={s.wrap}>
      <div><span className={s.label}>Para receptores judiciales de Chile</span>
        <h1>Todo lo que un receptor judicial necesita en un solo lugar.</h1>
        <p>Desde la primera consulta al Poder Judicial hasta el último cobro, lleva cada causa en un solo lugar. Arma rutas más cortas, prepara estampos sin volver a digitar y firma con tu certificado electrónico.</p>
        <div className={s.actions}><Link className={s.button} href={consult}>Quiero conocer el sistema <ArrowRight size={19}/></Link><a href="#funciones">Ver cómo funciona <ArrowDown size={17}/></a></div>
      </div><RoutePreview/>
    </div></section>
    <Integrations/>
    <Journey/>
    <section id="preguntas" className={s.wrap}><h2>Preguntas frecuentes</h2>
      {questions.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}
    </section>
    <footer><div className={s.wrap}><h2>Conversemos sobre tu oficina</h2><Link className={s.button} href={consult}>Quiero conocer el sistema <ArrowRight size={19}/></Link><Link href="/crear-cuenta">Soy abogado</Link></div></footer>
  </div>
}
