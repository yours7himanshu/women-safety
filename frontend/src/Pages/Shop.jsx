import { FiArrowRight, FiBookOpen, FiClock, FiMapPin, FiShield, FiUsers } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import Hero from '../Components/Hero/Hero';
import NewsLetter from '../Components/NewsLetter/NewsLetter';

const tools = [
  { title: 'Journey check-in', summary: 'Set a check-in deadline and choose who to notify if you miss it.', path: '/journeys', Icon: FiClock },
  { title: 'Trusted contacts', summary: 'Invite people you choose and see who has accepted.', path: '/familyDetails', Icon: FiUsers },
  { title: 'Safety & Rights Guide', summary: 'Look up sourced guidance on helplines, Zero FIR and digital privacy.', path: '/safety-guide', Icon: FiBookOpen },
  { title: 'Police station directory', summary: 'Look up nearby stations using public map data.', path: '/policeStation', Icon: FiMapPin },
  { title: 'Your location', summary: 'Check a location reading on this device.', path: '/userLocation', Icon: FiMapPin },
  { title: 'Self-defence resources', summary: 'Explore written guidance and optional media.', path: '/selfDefence', Icon: FiShield },
];

export default function Shop() {
  return (
    <div className="page page-stack">
      <Hero />
      <section className="page-stack" aria-labelledby="tools-heading">
        <h2 id="tools-heading" className="text-2xl">Safety tools and resources</h2>
        <ul className="resource-grid">
          {tools.map(({ title, summary, path, Icon }) => (
            <li key={path}>
              <Link className="resource-tile panel" to={path}>
                <span className="resource-icon"><Icon aria-hidden="true" /></span>
                <h3 className="flex items-center justify-between gap-2 font-bold">{title}<FiArrowRight className="shrink-0" aria-hidden="true" /></h3>
                <p>{summary}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <Link className="text-link" to="/services">Services</Link>
        <Link className="text-link" to="/community">Community</Link>
        <Link className="text-link" to="/donation">Donation</Link>
      </div>
      <NewsLetter />
    </div>
  );
}
