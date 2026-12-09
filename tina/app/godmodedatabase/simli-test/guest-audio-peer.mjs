/** Browser-only media seam. One incoming audio track is labelled from accepted room state. */
export function createGuestAudioPeer(localStream, verifiedParticipant, onRemoteAudio) {
  const tracks = localStream.getTracks();
  if (tracks.length !== 1 || tracks[0].kind !== 'audio') throw new Error('One local audio track is required.');
  const [localTrack] = tracks;
  const peer = new RTCPeerConnection({ iceServers: [] });
  peer.addTrack(localTrack, localStream);
  let remoteTrack;

  function close() {
    peer.close();
    localTrack.stop();
    remoteTrack?.stop();
  }

  peer.ontrack = ({ track }) => {
    if (track.kind !== 'audio' || remoteTrack) {
      track.stop();
      close();
      return;
    }
    remoteTrack = track;
    onRemoteAudio(verifiedParticipant, new MediaStream([track]));
  };

  async function localDescription() {
    if (peer.iceGatheringState !== 'complete') {
      await new Promise((resolve, reject) => {
        const finish = error => {
          clearTimeout(timer);
          peer.removeEventListener('icegatheringstatechange', stateChanged);
          if (error) reject(error);
          else resolve();
        };
        const stateChanged = () => {
          if (peer.iceGatheringState === 'complete') finish();
        };
        const timer = setTimeout(() => finish(new Error('Local ICE gathering timed out.')), 6000);
        peer.addEventListener('icegatheringstatechange', stateChanged);
        stateChanged();
      });
    }
    return peer.localDescription.toJSON();
  }

  return {
    async offer() {
      await peer.setLocalDescription(await peer.createOffer());
      return localDescription();
    },
    async answer(offer) {
      await peer.setRemoteDescription(offer);
      await peer.setLocalDescription(await peer.createAnswer());
      return localDescription();
    },
    applyAnswer(answer) { return peer.setRemoteDescription(answer); },
    setMuted(muted) { localTrack.enabled = !muted; },
    state() { return { connection: peer.connectionState, ice: peer.iceConnectionState, signaling: peer.signalingState, capture: localTrack.readyState, muted: !localTrack.enabled }; },
    async summary() {
      const stats = [...(await peer.getStats()).values()];
      return stats.filter(row => ['inbound-rtp', 'outbound-rtp', 'media-source'].includes(row.type)).map(row => ({
        type: row.type, sent: row.packetsSent, received: row.packetsReceived, bytes: row.bytesReceived ?? row.bytesSent, samples: row.totalSamplesReceived, audioLevel: row.audioLevel,
      }));
    },
    close,
  };
}
