import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import Navbar from './Components/Navbar/Navbar';
import Footer from './Components/Footer/Footer';
import ScrollToTop from './Components/ScrollToTop/ScrollToTop';
import AdaptiveUiProvider from './context/AdaptiveUiContext';

const Shop = lazy(() => import('./Pages/Shop'));
const Login = lazy(() => import('./Pages/LoginSignUp'));
const SignUp = lazy(() => import('./Pages/SignUp'));
const Newsletter = lazy(() => import('./Components/NewsLetter/NewsLetter'));
const Contact = lazy(() => import('./Pages/Contact'));
const Services = lazy(() => import('./Pages/Services'));
const About = lazy(() => import('./Pages/About'));
const Community = lazy(() => import('./Components/Community/Community'));
const UserLocation = lazy(() => import('./Pages/UserLocation'));
const PoliceStation = lazy(() => import('./Pages/PoliceStation'));
const Emergency = lazy(() => import('./Components/EmergencyButton/Emergency'));
const SelfDefence = lazy(() => import('./Pages/SelfDefence'));
const Donation = lazy(() => import('./Pages/Donation'));
const Contacts = lazy(() => import('./Pages/FamilyContactForm'));
const Message = lazy(() => import('./Components/Message Sent/Message'));
const InviteResponse = lazy(() => import('./Pages/InviteResponse'));
const RecipientAck = lazy(() => import('./Pages/RecipientAck'));
const SafetyGuide = lazy(() => import('./Pages/SafetyGuide'));
const JourneyCheckIn = lazy(() => import('./Pages/JourneyCheckIn'));

const screens = [
  ['/', Shop], ['/shop', Shop], ['/login', Login], ['/signUp', SignUp],
  ['/contact', Contact], ['/services', Services], ['/about', About],
  ['/community', Community], ['/userLocation', UserLocation], ['/detailDisplay', UserLocation],
  ['/policeStation', PoliceStation], ['/emergency', Emergency], ['/selfDefence', SelfDefence],
  ['/donation', Donation], ['/familyDetails', Contacts], ['/message', Message],
  ['/invite', InviteResponse], ['/invite/:token', InviteResponse], ['/ack/:token', RecipientAck],
  ['/safety-guide', SafetyGuide], ['/journeys', JourneyCheckIn],
];

export default function App() {
  return (
    <AdaptiveUiProvider>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <Navbar />
      <ScrollToTop />
      <main id="main-content" tabIndex={-1}>
        <Suspense fallback={<div className="page"><p className="loading-state" role="status">Loading page…</p></div>}>
          <Routes>
            {screens.map(([path, Screen]) => <Route key={path} path={path} element={<Screen />} />)}
            <Route path="/submit-newsletter" element={<Newsletter standalone />} />
            <Route path="*" element={
              <div className="page page-narrow page-stack">
                <div className="page-intro">
                  <h1>Page unavailable</h1>
                  <p>The page you requested could not be found.</p>
                </div>
                <div className="hero-actions">
                  <a className="action action-primary" href="/">Go home</a>
                  <a className="action action-urgent" href="tel:112">Call 112</a>
                </div>
              </div>
            } />
          </Routes>
        </Suspense>
      </main>
      <Footer />
    </AdaptiveUiProvider>
  );
}
