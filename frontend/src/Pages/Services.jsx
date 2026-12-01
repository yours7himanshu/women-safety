import { FiArrowUpRight, FiBookOpen, FiClock, FiCompass, FiLayers, FiMapPin, FiShield, FiUsers } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import SafetyMasthead from '../Components/SafetyMasthead';
import headerPhoto from '../Components/Assets/commuter-check-in.webp';

const tools = [
  ['/emergency', 'SOS check-in', 'Rehearse a check-in with verified contacts.', FiShield],
  ['/familyDetails', 'Trusted contacts', 'Invite someone you trust and manage who can receive check-ins.', FiUsers],
  ['/journeys', 'Timed journeys', 'Set a deadline and choose trusted recipients.', FiClock],
  ['/safety-guide', 'Safety & Rights Guide', 'Read sourced information about public resources for India.', FiBookOpen],
  ['/userLocation', 'Your location', 'Take a location reading on this device.', FiCompass],
  ['/policeStation', 'Police station directory', 'Look up nearby stations listed in public map data.', FiMapPin],
  ['/selfDefence', 'Self-defence resources', 'Browse written and illustrated material.', FiLayers],
];

export default function Services() {
  return (
    <div className="page page-stack">
      <SafetyMasthead photo={headerPhoto} description="A woman checking her phone while waiting for transport">
        <span className="section-label"><FiLayers aria-hidden="true" /> ProtectHerZone directory</span>
        <h1>Safety tools</h1>
        <p>Choose a ProtectHerZone tool or public resource.</p>
      </SafetyMasthead>
      <ul className="resource-grid">
        {tools.map(([path, title, description, Icon]) => (
          <li key={path}>
            <Link to={path} className="panel resource-tile">
              <span className="resource-icon"><Icon aria-hidden="true" /></span>
              <h2 className="flex items-center justify-between gap-2 font-bold">
                <span>{title}</span>
                <FiArrowUpRight className="shrink-0" aria-hidden="true" />
              </h2>
              <p>{description}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
