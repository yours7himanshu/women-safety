import { Link } from 'react-router-dom';

const tools = [
  ['/emergency', 'SOS check-in', 'Rehearse a check-in with verified contacts.'],
  ['/journeys', 'Timed journeys', 'Set a deadline and choose trusted recipients.'],
  ['/safety-guide', 'Safety & Rights Guide', 'Read sourced information about public resources for India.'],
  ['/userLocation', 'Your location', 'Take a location reading on this device.'],
  ['/policeStation', 'Police station directory', 'Look up nearby stations listed in public map data.'],
  ['/selfDefence', 'Self-defence resources', 'Browse written and illustrated material.'],
];

export default function Services() {
  return (
    <div className="page page-stack">
      <div className="page-intro"><h1>Safety tools</h1><p>Choose a ProtectHerZone tool or public resource.</p></div>
      <ul className="resource-grid">
        {tools.map(([path, title, description]) => (
          <li key={path}><Link to={path} className="panel resource-tile"><h2>{title}</h2><p>{description}</p></Link></li>
        ))}
      </ul>
    </div>
  );
}
