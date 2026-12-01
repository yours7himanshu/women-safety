import { FiShield } from 'react-icons/fi';
import SafetyMasthead from '../Components/SafetyMasthead';
import headerPhoto from '../Components/Assets/training-session.webp';
import { Link } from 'react-router-dom';
import AdaptiveMedia from '../Components/AdaptiveMedia';
import resourceOverview from '../Components/Assets/1.jpg';
import resourceTips from '../Components/Assets/image2.jpg';
import resourceResponse from '../Components/Assets/image4.jpg';
import resourceExampleOne from '../Components/Assets/image5.jpg';
import resourceExampleTwo from '../Components/Assets/image6.jpg';
import video from '../Components/Assets/defence-video.mp4';

export default function SelfDefence() {
  return (
    <div className="page page-stack">
      <SafetyMasthead photo={headerPhoto} description="Women preparing for boxing practice in a gym">
        <span className="section-label"><FiShield aria-hidden="true" /> Practice library</span>
        <h1>Self-defence resources</h1>
        <p>Keep emergency contacts accessible and use the 112 dialler for immediate help in India.</p>
      </SafetyMasthead>
      <div className="split-layout">
        <section className="panel space-y-4">
          <h2 className="text-xl">Preparing for a journey</h2>
          <p>Agree on a check-in time with someone you trust and tell them what you’d like them to do if you miss it.</p>
          <Link className="action action-secondary" to="/journeys">Open journey check-in</Link>
        </section>
        <section className="panel space-y-4">
          <h2 className="text-xl">Optional demonstration</h2>
          <AdaptiveMedia source={video} description="Self-defence demonstration" video />
        </section>
      </div>
      <section className="panel space-y-3" aria-labelledby="defence-illustrations">
        <h2 id="defence-illustrations" className="text-xl">Illustrated resources</h2>
        <div className="resource-grid">
          <AdaptiveMedia source={resourceOverview} description="Self-defence overview" />
          <AdaptiveMedia source={resourceTips} description="Self-defence tips" />
          <AdaptiveMedia source={resourceResponse} description="Emergency response illustration" />
          <AdaptiveMedia source={resourceExampleOne} description="Self-defence illustration one" />
          <AdaptiveMedia source={resourceExampleTwo} description="Self-defence illustration two" />
        </div>
      </section>
    </div>
  );
}
