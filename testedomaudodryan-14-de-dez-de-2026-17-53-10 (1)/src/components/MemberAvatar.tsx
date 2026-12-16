import { useEffect, useState } from 'react';
import { TeamMember } from '../types';

interface MemberAvatarProps {
  member: Pick<TeamMember, 'name' | 'shortName' | 'avatarInitial' | 'avatarUrl' | 'accentColor'>;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  shape?: 'circle' | 'rounded';
  ringClassName?: string;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<MemberAvatarProps['size']>, string> = {
  xs: 'w-5 h-5 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-20 h-20 text-2xl',
};

export function MemberAvatar({
  member,
  size = 'sm',
  shape = 'circle',
  ringClassName = '',
  className = '',
}: MemberAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [member.avatarUrl]);

  const radiusClass =
    shape === 'circle'
      ? 'rounded-full'
      : size === 'xs'
        ? 'rounded-md'
        : size === 'sm'
          ? 'rounded-xl'
          : 'rounded-2xl';

  const hasPhoto = Boolean(member.avatarUrl) && !imgFailed;

  return (
    <div
      className={`relative inline-flex items-center justify-center font-display font-bold text-white shrink-0 overflow-hidden select-none ${SIZE_CLASSES[size]} ${radiusClass} ${ringClassName} ${className}`}
      style={{
        backgroundColor: hasPhoto ? '#1E293B' : member.accentColor,
      }}
      title={member.name}
    >
      {hasPhoto ? (
        <img
          src={member.avatarUrl}
          alt={`Foto de ${member.name}`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span>{member.avatarInitial}</span>
      )}
    </div>
  );
}
