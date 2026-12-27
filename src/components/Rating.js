import { BsStar, BsStarFill } from 'react-icons/bs';

export default function Rating({ productId }) {
  if (process.env.NODE_ENV !== 'development') return null;

  const score = 3 + (
    Array.from(productId || '')
      .reduce((sum, char) => sum + char.charCodeAt(0), 0) % 3
  );

  return (
    <div className="mt-1 flex items-center gap-1 text-sm">
      {Array.from({ length: 5 }, (_, i) =>
        i < score ? (
          <BsStarFill key={i} className="text-yellow-400" />
        ) : (
          <BsStar key={i} className="text-gray-400" />
        )
      )}

      <span className="ml-1 text-xs text-gray-500">
        ({score}/5)
      </span>
    </div>
  );
}