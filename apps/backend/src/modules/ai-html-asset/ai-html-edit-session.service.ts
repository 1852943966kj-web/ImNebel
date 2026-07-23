import {
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AiHtmlAssetStatus } from '../../database/enums/ai-html-asset.enums';
import { AiHtmlAssetService } from './ai-html-asset.service';
import {
  AiHtmlEditIndexError,
  buildAiHtmlEditSessionDescriptor,
} from './ai-html-edit-indexer';

@Injectable()
export class AiHtmlEditSessionService {
  constructor(private readonly assetService: AiHtmlAssetService) {}

  async describe(assetId: string, actorId: string, versionId?: string) {
    const owned = await this.assetService.loadOwnedAssetVersion(
      assetId,
      versionId,
      actorId,
    );
    if (owned.asset.status !== AiHtmlAssetStatus.EDITABLE) {
      throw new ConflictException('AI_HTML_ASSET_NOT_EDITABLE');
    }

    try {
      return buildAiHtmlEditSessionDescriptor({
        assetId: owned.asset.id,
        assetName: owned.asset.assetName,
        assetStatus: AiHtmlAssetStatus.EDITABLE,
        assetVersionId: owned.version.id,
        assetVersionNo: owned.version.versionNo,
        isCurrentVersion: owned.asset.currentVersionId === owned.version.id,
        semanticModelVersionId: owned.version.semanticModelVersionId,
        bundle: owned.bundle,
      });
    } catch (error) {
      if (error instanceof AiHtmlEditIndexError) {
        throw new UnprocessableEntityException({
          code: error.code,
          issues: error.issues
            .slice(0, 100)
            .map(({ path, code }) => ({ path, code })),
        });
      }
      throw error;
    }
  }
}
