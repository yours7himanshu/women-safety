import AdaptiveMedia from '../Components/AdaptiveMedia';
import UPI from '../Components/Assets/UPI.jpg';

export default function Donation() {
  return (
    <div className="page page-narrow page-stack">
      <h1>Donation</h1>
      <section className="panel space-y-3" aria-label="Donation QR code">
        <p>View the UPI QR code if you choose to donate.</p>
        <AdaptiveMedia source={UPI} description="UPI donation QR code" className="media-frame max-w-sm" />
      </section>
    </div>
  );
}
