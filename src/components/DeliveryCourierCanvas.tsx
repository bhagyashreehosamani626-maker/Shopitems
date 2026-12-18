import React, { useRef, useEffect, useState } from 'react';

interface DeliveryCourierCanvasProps {
  className?: string;
}

export const DeliveryCourierCanvas: React.FC<DeliveryCourierCanvasProps> = ({ className }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const img = new Image();
    img.src = '/assets/aistudio/WhatsApp_Image_2026-10-28_at_10.17.43_PM_a54f5b3c.jpeg';
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Source coordinates from the 720 x 1640 reference screenshot:
      // The delivery courier is located from X: 315 to 675, Y: 605 to 1060
      const sx = 315;
      const sy = 605;
      const sw = 360;
      const sh = 455;

      canvas.width = sw * 2; // Hi-DPI 2x
      canvas.height = sh * 2;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Draw the cropped delivery courier & grocery box region
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      setLoaded(true);
    };
  }, []);

  return (
    <div className={`relative flex items-center justify-center ${className || ''}`}>
      <canvas
        ref={canvasRef}
        className={`w-full max-w-[420px] sm:max-w-[480px] h-auto object-contain transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          filter: 'drop-shadow(0 20px 30px rgba(0, 0, 0, 0.4))'
        }}
      />
      {!loaded && (
        <div className="w-[360px] h-[450px] rounded-3xl bg-emerald-900/30 animate-pulse border border-emerald-500/20 flex items-center justify-center">
          <span className="text-xs text-emerald-300">Loading Grocery Visual...</span>
        </div>
      )}
    </div>
  );
};
