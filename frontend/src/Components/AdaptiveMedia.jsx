import { useState } from 'react';
import PropTypes from 'prop-types';
import { useAdaptiveUi } from '../context/useAdaptiveUi';

export default function AdaptiveMedia({ source, description, video = false, className = 'media-frame' }) {
  const { offline, lowData } = useAdaptiveUi();
  const [requested, setRequested] = useState(false);
  const [imageState, setImageState] = useState("loading");
  const available = !offline && (requested || (!lowData && !video));
  return (
    <div className={className}>
      {available && video && <video aria-label={description} controls playsInline preload="metadata" src={source}>
        Your browser does not support this video.
      </video>}
      {available && !video && imageState !== 'error' && (
        <img alt={description} src={source} loading="lazy" decoding="async"
          onLoad={() => setImageState('ready')} onError={() => setImageState('error')} />
      )}
      {available && !video && imageState !== 'ready' && (
        <p className="media-status" role="status">{imageState === 'error' ? 'Image unavailable.' : 'Loading image…'}</p>
      )}
      {!available && <div className="p-4 text-center space-y-2">
        <button type="button" className="action action-secondary" onClick={() => setRequested(true)} disabled={offline}>
          {video ? 'Load video' : 'Load image'}
        </button>
        {offline && <p className="field-help">Available when you reconnect.</p>}
      </div>}
    </div>
  );
}

AdaptiveMedia.propTypes = {
  source: PropTypes.string.isRequired, description: PropTypes.string.isRequired,
  video: PropTypes.bool, className: PropTypes.string,
};
