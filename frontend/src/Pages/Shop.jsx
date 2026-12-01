import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowUpRight, FiBookOpen, FiClock, FiCompass, FiMapPin, FiShield, FiUsers } from 'react-icons/fi';
import trainingPhoto from '../Components/Assets/training-session.webp';
import Hero from '../Components/Hero/Hero';
import NewsLetter from '../Components/NewsLetter/NewsLetter';
import AdaptiveMedia from '../Components/AdaptiveMedia';
import journeyPhoto from '../Components/Assets/commuter-check-in.webp';
import friendsPhoto from '../Components/Assets/phone-support.webp';
import stationPhoto from '../Components/Assets/police-directory.webp';

const LocationTool = lazy(() => import('./UserLocation'));
const StationTool = lazy(() => import('./PoliceStation'));

const featured = [
  { title: 'Journey check-in', summary: 'Set a deadline and choose who hears from you.', path: '/journeys', Icon: FiClock, photo: journeyPhoto },
  { title: 'Trusted contacts', summary: 'Build your circle of people to check in with.', path: '/familyDetails', Icon: FiUsers, photo: friendsPhoto },
  { title: 'Police station finder', summary: 'Explore nearby listings and get directions.', path: '/policeStation', Icon: FiMapPin, photo: stationPhoto },
];
const resources = [
  { title: 'Report cybercrime', summary: 'Visit India’s National Cyber Crime Reporting Portal.', path: 'https://cybercrime.gov.in/', Icon: FiShield },
  { title: 'National Commission for Women', summary: 'Find complaint and support information on the NCW website.', path: 'https://www.ncw.gov.in/', Icon: FiUsers },
  { title: 'Safety & Rights Guide', summary: 'Explore helplines, rights and digital privacy.', path: '/safety-guide', Icon: FiBookOpen },
];

export default function Shop() {
  const [mapTool, setMapTool] = useState(null);
  return (
    <div className="page home">
      <Hero />
      <section aria-labelledby="everyday-tools">
        <div className="section-heading"><h2 id="everyday-tools">Everyday safety tools</h2><Link to="/services">All services <FiArrowUpRight aria-hidden="true" /></Link></div>
        <div className="feature-deck">
          {featured.map(({ title, summary, path, Icon, photo }) => (
            <article className="feature-card" key={path}>
              <AdaptiveMedia className="card-photo" description="" source={photo} />
              <Link to={path}><span className="feature-title"><Icon aria-hidden="true" />{title}<FiArrowUpRight aria-hidden="true" /></span><p>{summary}</p></Link>
            </article>
          ))}
        </div>
      </section>
      <section className="home-map-desk" aria-labelledby="local-tools">
        <div className="section-heading"><h2 id="local-tools">Location &amp; nearby help</h2></div>
        <div className="tool-switch">
          {[['location', 'Use my live map', FiCompass], ['stations', 'Find police stations', FiMapPin]].map(([id, label, Icon]) =>
            <button type="button" key={id} aria-controls="home-map-tool" aria-expanded={mapTool === id}
              onClick={() => setMapTool(mapTool === id ? null : id)}><Icon aria-hidden="true" />{label}</button>)}
        </div>
        <div id="home-map-tool"><Suspense fallback={<p role="status">Loading tool…</p>}>
          {mapTool === 'location' && <LocationTool embedded />}
          {mapTool === 'stations' && <StationTool embedded />}
        </Suspense></div>
      </section>
      <section aria-labelledby="explore-heading">
        <div className="section-heading"><h2 id="explore-heading">Rights, reporting &amp; support</h2></div>
        <div className="resource-strip">{resources.map(({ title, summary, path, Icon }) => (
          path.startsWith('https:') ? <a key={path} href={path} target="_blank" rel="noreferrer"><Icon aria-hidden="true" /><strong>{title}</strong><span>{summary}</span><FiArrowUpRight aria-hidden="true" /></a> :
          <Link key={path} to={path}><Icon aria-hidden="true" /><strong>{title}</strong><span>{summary}</span><FiArrowUpRight aria-hidden="true" /></Link>
        ))}</div>
      </section>
      <section className="practice-spread" aria-labelledby="practice-heading">
        <AdaptiveMedia source={trainingPhoto} description="Women preparing for boxing practice in a gym" className="practice-photo" />
        <div><h2 id="practice-heading">Practise your safety plan</h2>
          <p>Explore the self-defence library, then rehearse a check-in with someone who has accepted your invitation.</p>
          <div className="hero-actions"><Link className="action action-primary" to="/selfDefence">Self-defence library <FiArrowUpRight aria-hidden="true" /></Link>
            <Link className="action action-secondary" to="/emergency">Rehearse SOS</Link></div>
        </div>
      </section>
      <div className="more-links">{[['About the project','/about'],['Community','/community'],['Support the project','/donation'],['Contact','/contact']].map(([label,path]) =>
        <Link key={path} to={path}>{label} <FiArrowUpRight aria-hidden="true" /></Link>)}</div>
      <NewsLetter />
    </div>
  );
}
